// The parts of Android that the updaters name, each doing only what they use it for.
package android.app

import android.content.Context
import android.content.Intent

class PendingIntent(val intentSender: String) {
    companion object {
        const val FLAG_UPDATE_CURRENT = 1
        const val FLAG_MUTABLE = 2
        fun getBroadcast(context: Context, id: Int, intent: Intent, flags: Int) = PendingIntent("$id")
    }
}
