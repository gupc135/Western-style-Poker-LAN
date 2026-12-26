# Keep WebView @JavascriptInterface methods for AndroidLanBridge
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep public class com.gupc.westernpokerlan.MainActivity$AndroidLanBridge {
    public *;
}

# Keep foreground service entry
-keep public class com.gupc.westernpokerlan.lan.LanHostService {
    public *;
}
