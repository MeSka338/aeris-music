//! Apple's system Bonjour APIs avoid raw multicast sockets/entitlements on iOS.
use crate::repository::Result;
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    pub device_id: String,
    pub host: String,
    pub port: u16,
}
#[cfg(target_vendor = "apple")]
mod apple {
    use super::*;
    use std::{
        ffi::{CStr, CString, c_char, c_void},
        sync::{
            Arc,
            atomic::{AtomicBool, Ordering},
        },
        time::{Duration, Instant},
    };
    type Ref = *mut c_void;
    const TYPE: &str = "_aero-sync._tcp";
    #[link(name = "System")]
    unsafe extern "C" {
        fn DNSServiceRegister(
            out: *mut Ref,
            flags: u32,
            interface: u32,
            name: *const c_char,
            kind: *const c_char,
            domain: *const c_char,
            host: *const c_char,
            port: u16,
            txt_len: u16,
            txt: *const c_void,
            callback: Option<
                unsafe extern "C" fn(
                    Ref,
                    u32,
                    i32,
                    *const c_char,
                    *const c_char,
                    *const c_char,
                    *mut c_void,
                ),
            >,
            context: *mut c_void,
        ) -> i32;
        fn DNSServiceBrowse(
            out: *mut Ref,
            flags: u32,
            interface: u32,
            kind: *const c_char,
            domain: *const c_char,
            callback: unsafe extern "C" fn(
                Ref,
                u32,
                u32,
                i32,
                *const c_char,
                *const c_char,
                *const c_char,
                *mut c_void,
            ),
            context: *mut c_void,
        ) -> i32;
        fn DNSServiceResolve(
            out: *mut Ref,
            flags: u32,
            interface: u32,
            name: *const c_char,
            kind: *const c_char,
            domain: *const c_char,
            callback: unsafe extern "C" fn(
                Ref,
                u32,
                u32,
                i32,
                *const c_char,
                *const c_char,
                u16,
                u16,
                *const u8,
                *mut c_void,
            ),
            context: *mut c_void,
        ) -> i32;
        fn DNSServiceRefSockFD(service: Ref) -> i32;
        fn DNSServiceProcessResult(service: Ref) -> i32;
        fn DNSServiceRefDeallocate(service: Ref);
    }
    fn process(service: Ref, ms: i32) -> Result<()> {
        unsafe {
            let mut fd = libc::pollfd {
                fd: DNSServiceRefSockFD(service),
                events: libc::POLLIN,
                revents: 0,
            };
            if fd.fd < 0 {
                return Err("Bonjour недоступен".into());
            }
            if libc::poll(&mut fd, 1, ms) > 0 && DNSServiceProcessResult(service) != 0 {
                return Err(
                    "Нет доступа к локальной сети. Проверьте разрешение в настройках.".into(),
                );
            }
        }
        Ok(())
    }
    pub struct Announcement {
        stop: Arc<AtomicBool>,
        worker: Option<std::thread::JoinHandle<()>>,
    }
    impl Drop for Announcement {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::SeqCst);
            if let Some(h) = self.worker.take() {
                let _ = h.join();
            }
        }
    }
    pub fn publish(id: &str, port: u16) -> Result<Announcement> {
        let name = CString::new(id).map_err(|e| e.to_string())?;
        let kind = CString::new(TYPE).unwrap();
        let mut service = std::ptr::null_mut();
        let error = unsafe {
            DNSServiceRegister(
                &mut service,
                0,
                0,
                name.as_ptr(),
                kind.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                port.to_be(),
                0,
                std::ptr::null(),
                None,
                std::ptr::null_mut(),
            )
        };
        if error != 0 {
            return Err(format!("Не удалось опубликовать устройство: {error}"));
        }
        let stop = Arc::new(AtomicBool::new(false));
        let cancelled = stop.clone();
        let ptr = service as usize;
        let worker = std::thread::spawn(move || {
            let service = ptr as Ref;
            while !cancelled.load(Ordering::SeqCst) {
                if process(service, 100).is_err() {
                    break;
                }
            }
            unsafe { DNSServiceRefDeallocate(service) }
        });
        Ok(Announcement {
            stop,
            worker: Some(worker),
        })
    }
    struct Found {
        name: String,
        kind: String,
        domain: String,
        interface: u32,
    }
    unsafe extern "C" fn browse(
        _: Ref,
        flags: u32,
        interface: u32,
        error: i32,
        name: *const c_char,
        kind: *const c_char,
        domain: *const c_char,
        context: *mut c_void,
    ) {
        if error == 0 && flags & 2 != 0 {
            unsafe {
                let found = &mut *(context as *mut Vec<Found>);
                found.push(Found {
                    name: CStr::from_ptr(name).to_string_lossy().into(),
                    kind: CStr::from_ptr(kind).to_string_lossy().into(),
                    domain: CStr::from_ptr(domain).to_string_lossy().into(),
                    interface,
                });
            }
        }
    }
    unsafe extern "C" fn resolved(
        _: Ref,
        _: u32,
        _: u32,
        error: i32,
        _: *const c_char,
        host: *const c_char,
        port: u16,
        _: u16,
        _: *const u8,
        context: *mut c_void,
    ) {
        if error == 0 {
            unsafe {
                *(context as *mut Option<(String, u16)>) = Some((
                    CStr::from_ptr(host)
                        .to_string_lossy()
                        .trim_end_matches('.')
                        .into(),
                    u16::from_be(port),
                ));
            }
        }
    }
    pub fn discover() -> Result<Vec<Endpoint>> {
        let mut found: Vec<Found> = Vec::new();
        let kind = CString::new(TYPE).unwrap();
        let mut service = std::ptr::null_mut();
        if unsafe {
            DNSServiceBrowse(
                &mut service,
                0,
                0,
                kind.as_ptr(),
                std::ptr::null(),
                browse,
                &mut found as *mut _ as *mut c_void,
            )
        } != 0
        {
            return Err("Поиск устройств недоступен. Проверьте разрешение локальной сети.".into());
        }
        let until = Instant::now() + Duration::from_secs(3);
        let result: Result<()> = (|| {
            while Instant::now() < until {
                process(service, 100)?;
            }
            Ok(())
        })();
        unsafe { DNSServiceRefDeallocate(service) };
        result?;
        let mut out = Vec::new();
        for f in found.into_iter().take(16) {
            let mut service = std::ptr::null_mut();
            let name = CString::new(f.name.clone()).map_err(|e| e.to_string())?;
            let kind = CString::new(f.kind).map_err(|e| e.to_string())?;
            let domain = CString::new(f.domain).map_err(|e| e.to_string())?;
            let mut answer: Option<(String, u16)> = None;
            if unsafe {
                DNSServiceResolve(
                    &mut service,
                    0,
                    f.interface,
                    name.as_ptr(),
                    kind.as_ptr(),
                    domain.as_ptr(),
                    resolved,
                    &mut answer as *mut _ as *mut c_void,
                )
            } == 0
            {
                let until = Instant::now() + Duration::from_millis(500);
                while answer.is_none() && Instant::now() < until {
                    if process(service, 50).is_err() {
                        break;
                    }
                }
                unsafe { DNSServiceRefDeallocate(service) }
                if let Some((host, port)) = answer {
                    out.push(Endpoint {
                        device_id: f.name,
                        host,
                        port,
                    });
                }
            }
        }
        out.sort_by(|a, b| a.device_id.cmp(&b.device_id));
        out.dedup_by(|a, b| a.device_id == b.device_id);
        Ok(out)
    }
}
#[cfg(target_vendor = "apple")]
pub use apple::*;
#[cfg(not(target_vendor = "apple"))]
pub struct Announcement;
#[cfg(not(target_vendor = "apple"))]
pub fn publish(_: &str, _: u16) -> Result<Announcement> {
    Err("Bonjour поддерживается на устройствах Apple".into())
}
#[cfg(not(target_vendor = "apple"))]
pub fn discover() -> Result<Vec<Endpoint>> {
    Err("Bonjour недоступен".into())
}
