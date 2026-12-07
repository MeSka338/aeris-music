fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        println!("cargo:rerun-if-changed=ios/NativeAudio.mm");
        cc::Build::new()
            .cpp(true)
            .file("ios/NativeAudio.mm")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .flag("-std=c++17")
            .compile("aeris_native_audio");
        for framework in ["AVFoundation", "MediaPlayer", "UIKit", "Foundation"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}
