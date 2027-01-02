// The present code of the app, used in the same way as the published versions (see published.py).
package app.ember.reader

import androidx.appcompat.app.AppCompatActivity
import fakes.Heard
import fakes.Running

typealias Theme = fakes.Theme
typealias Dialogs = fakes.Dialogs

object R {
    object string {
        const val app_name = 1
        const val native_hash = 2
    }
}

class Present(activity: AppCompatActivity, heard: Heard) : Running {
    val updater = Updater(activity, ThisApp.read(activity), { fakes.Theme }, { heard.notes += it }, { heard.looks += it })
    override fun start() = updater.restyleScript()
    override fun check(byYou: Boolean) = updater.check(userAsked = byYou)
    override fun version() = updater.version()
    override fun lookBuild() = updater.restyleBuild()
    override fun close() = updater.shutDown()
}
