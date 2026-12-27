# Keep WebView @JavascriptInterface methods for AndroidLanBridge
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep public class com.gupc.westernpokerlan.MainActivity$AndroidLanBridge {
    public *;
}

# Rhino loads its interpreter by class name, and its regexp engine via ServiceLoader.
-keep class org.mozilla.javascript.Interpreter { *; }
-keep class org.mozilla.javascript.NativeContinuation { *; }
-keep class org.mozilla.javascript.RegExpLoader { *; }
-keep class org.mozilla.javascript.regexp.RegExpLoaderImpl { *; }

# Rhino's optional JavaBean converter is never used by the JSON-only host.
-dontwarn java.beans.BeanDescriptor
-dontwarn java.beans.BeanInfo
-dontwarn java.beans.IntrospectionException
-dontwarn java.beans.Introspector
-dontwarn java.beans.PropertyDescriptor

# Keep foreground service entry
-keep public class com.gupc.westernpokerlan.lan.LanHostService {
    public *;
}
