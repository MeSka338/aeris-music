use crate::repository::Result;
#[cfg(not(test))]
const SERVICE: &str = "com.khaled.aero.sync.v1";
#[cfg(all(target_vendor = "apple", not(test)))]
pub fn get(account: &str) -> Result<Option<String>> {
    match security_framework::passwords::get_generic_password(SERVICE, account) {
        Ok(v) => String::from_utf8(v).map(Some).map_err(|e| e.to_string()),
        Err(e) if e.code() == -25300 => Ok(None),
        Err(e) => Err(format!("Не удалось открыть Keychain: {e}")),
    }
}
#[cfg(all(target_vendor = "apple", not(test)))]
pub fn set(account: &str, value: &str) -> Result<()> {
    security_framework::passwords::set_generic_password(SERVICE, account, value.as_bytes())
        .map_err(|e| format!("Не удалось сохранить ключ в Keychain: {e}"))
}
#[cfg(all(target_vendor = "apple", not(test)))]
pub fn remove(account: &str) -> Result<()> {
    match security_framework::passwords::delete_generic_password(SERVICE, account) {
        Ok(()) => Ok(()),
        Err(e) if e.code() == -25300 => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
#[cfg(all(not(target_vendor = "apple"), not(test)))]
pub fn get(_: &str) -> Result<Option<String>> {
    Err("Wi-Fi синхронизация пока доступна на Mac и iPhone".into())
}
#[cfg(all(not(target_vendor = "apple"), not(test)))]
pub fn set(_: &str, _: &str) -> Result<()> {
    Err("Keychain недоступен".into())
}
#[cfg(all(not(target_vendor = "apple"), not(test)))]
pub fn remove(_: &str) -> Result<()> {
    Ok(())
}

#[cfg(test)]
fn memory() -> &'static std::sync::Mutex<std::collections::BTreeMap<String, String>> {
    static STORE: std::sync::OnceLock<
        std::sync::Mutex<std::collections::BTreeMap<String, String>>,
    > = std::sync::OnceLock::new();
    STORE.get_or_init(Default::default)
}
#[cfg(test)]
pub fn get(account: &str) -> Result<Option<String>> {
    Ok(memory().lock().unwrap().get(account).cloned())
}
#[cfg(test)]
pub fn set(account: &str, value: &str) -> Result<()> {
    memory()
        .lock()
        .unwrap()
        .insert(account.into(), value.into());
    Ok(())
}
#[cfg(test)]
pub fn remove(account: &str) -> Result<()> {
    memory().lock().unwrap().remove(account);
    Ok(())
}
