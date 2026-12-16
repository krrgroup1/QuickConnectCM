-keep class com.wireguard.** { *; }
-dontwarn com.wireguard.**
-keepattributes *Annotation*, Signature
-keepclassmembers class * {
    @kotlinx.serialization.SerialName <fields>;
}
