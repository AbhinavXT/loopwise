# The Claude SDK (anthropic-java) brings OpenTelemetry's API, which refers to AutoValue
# annotations that are only needed at its own build time.
-dontwarn com.google.auto.value.AutoValue
-dontwarn com.google.auto.value.AutoValue$*
