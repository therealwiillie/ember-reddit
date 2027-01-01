package androidx.appcompat.app

import android.content.Context
import fakes.App

class AppCompatActivity(app: App) : Context(app) {
    val isFinishing = false
    val isDestroyed = false
}
