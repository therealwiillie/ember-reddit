package android.os

import fakes.MainThread

object Build {
    object VERSION { const val SDK_INT = 35 }
    object VERSION_CODES { const val S = 31 }
}

class Looper { companion object { fun getMainLooper() = Looper() } }

class Handler(looper: Looper) { fun post(work: Runnable) { MainThread.waiting += work } }

object SystemClock { fun elapsedRealtime() = System.nanoTime() / 1_000_000 }
