# Consumer proguard rules for tauri-plugin-downplay
-keepattributes RuntimeVisibleAnnotations,Signature

# Tauri plugin entry points and reflection-invoked commands/callbacks
-keep @app.tauri.annotation.TauriPlugin class com.downplay.plugin.** {
    public <init>(android.app.Activity);
    @app.tauri.annotation.Command <methods>;
    @app.tauri.annotation.ActivityCallback <methods>;
}

# Tauri InvokeArg payloads deserialized via reflection/Jackson
-keep @app.tauri.annotation.InvokeArg class com.downplay.plugin.** {
    <init>(...);
    <fields>;
    <methods>;
}

# Android manifest components
-keep class com.downplay.plugin.PlaybackService { *; }
-keep class com.downplay.plugin.DownloadService { *; }
-keep class com.downplay.plugin.LoginBrowserActivity { *; }

# youtubedl-android and ffmpeg JNI / reflection classes
-keep class com.yausername.youtubedl_android.** { *; }
-keep class com.yausername.ffmpeg.** { *; }
