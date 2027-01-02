// A made-up internet: whatever asks for an address gets the answer that was set for it.
package fakes

import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler

class Answer(val code: Int, val body: ByteArray = ByteArray(0), val to: String? = null) {
    constructor(code: Int, body: String) : this(code, body.toByteArray())
}

object Web {
    var answer: (String) -> Answer = { Answer(599) }
    val asked = ArrayList<String>()

    /** From here on no address leads out of this program. */
    fun takeOver() = URL.setURLStreamHandlerFactory { kind ->
        if (kind != "https" && kind != "http") null else object : URLStreamHandler() {
            override fun openConnection(url: URL): URLConnection = Connection(url)
        }
    }

    private class Connection(url: URL) : HttpURLConnection(url) {
        private val given: Answer by lazy {
            synchronized(asked) { asked += url.toString() }
            answer(url.toString())
        }
        override fun connect() = Unit
        override fun disconnect() = Unit
        override fun usingProxy() = false
        override fun getResponseCode() = given.code
        override fun getHeaderField(name: String): String? = if (name == "Location") given.to else null
        override fun getInputStream(): InputStream = ByteArrayInputStream(given.body)
    }
}
