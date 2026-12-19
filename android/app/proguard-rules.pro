-keep class com.wireguard.** { *; }
-dontwarn com.wireguard.**
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
-keepclassmembers class * {
    @kotlinx.serialization.SerialName <fields>;
}
-keepclassmembers class kotlinx.serialization.json.** { *; }
-keep,includedescriptorclasses class com.quickconnect.cm.core.network.**$$serializer { *; }
-keepclassmembers class com.quickconnect.cm.core.network.** {
    *** Companion;
}
-keepclasseswithmembers class com.quickconnect.cm.core.network.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep interface com.quickconnect.cm.core.network.QuickConnectApiService { *; }
-dontwarn okhttp3.**
-dontwarn okio.**

