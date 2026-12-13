# Preserve kotlinx.serialization metadata for SyncProtocol v1 and public search DTOs
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keepclassmembers class com.medialocker.app.** { *** Companion; }
-keep,includedescriptorclasses class com.medialocker.app.core.domain.**$$serializer { *; }
-keep,includedescriptorclasses class com.medialocker.app.data.search.**$$serializer { *; }
-keep,includedescriptorclasses class com.medialocker.app.data.backup.**$$serializer { *; }
