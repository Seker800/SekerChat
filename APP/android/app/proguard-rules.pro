# Retrofit interfaces are bound by annotations at runtime.
-keepattributes Signature, InnerClasses, EnclosingMethod
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations
-keepclassmembers,allowshrinking,allowoptimization interface * {
    @retrofit2.http.* <methods>;
}
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation

# kotlinx.serialization: generated serializers are looked up reflectively.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.sekerchat.android.**$$serializer { *; }
-keepclassmembers class com.sekerchat.android.** {
    *** Companion;
}
-keepclasseswithmembers class com.sekerchat.android.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep class com.sekerchat.android.core.model.** { *; }

# Room generates implementations that extend the abstract database/DAO types.
-keep class * extends androidx.room.RoomDatabase { *; }
-keep @androidx.room.Entity class * { *; }
-dontwarn androidx.room.paging.**

# OkHttp/Okio optional dependencies.
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
