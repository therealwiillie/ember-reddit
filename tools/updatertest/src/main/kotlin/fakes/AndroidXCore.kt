package androidx.core.content

import android.content.Intent

object IntentCompat { fun <T> getParcelableExtra(intent: Intent, name: String, kind: Class<T>): T? = null }
