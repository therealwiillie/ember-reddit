// Android's own Uri, as far as Sample.kt uses it, for checks that run without Android.
// It is never part of the app.
package android.net

class Uri private constructor(private val from: java.net.URI) {
    val scheme: String? get() = from.scheme
    val host: String? get() = from.host
    val path: String? get() = from.path

    companion object {
        fun parse(text: String) = Uri(java.net.URI(text))
    }
}
