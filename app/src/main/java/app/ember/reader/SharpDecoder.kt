package app.ember.reader

import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.drawable.BitmapDrawable
import android.media.ExifInterface
import coil.ImageLoader
import coil.decode.DecodeResult
import coil.decode.Decoder
import coil.decode.ImageSource
import coil.fetch.SourceResult
import coil.request.Options
import java.io.File
import java.io.FileInputStream

/**
 * Turns the full-size original of a picture into something the viewer can draw,
 * for when you zoom in. Used by [MediaViewer] for that one request only; every
 * other picture goes through Coil's own decoding.
 *
 * Two things decide how big it is made:
 *
 *  - `maxBytes`, how much memory the finished picture may take. A picture that
 *    fits is decoded dot for dot, as sharp as the original. One that does not is
 *    decoded at a half, a quarter (and so on) of its size each way, the largest
 *    of those that fits. Only those steps are used because the phone can make them
 *    while it reads the file, without first holding the whole original in memory:
 *    the memory a picture takes is never more than this limit, however big the
 *    file. (Android refuses to draw a single picture over about 100 MB, which is a
 *    crash, not a blank; the limit is kept well under that.)
 *  - `maxSide`, the longest either side may be. Android 8.0 and 8.1 draw through
 *    an older engine that cannot draw a picture wider or taller than the graphics
 *    chip's limit (4096 dots on many phones of that time); newer Android cuts such a
 *    picture into tiles by itself, so there it only needs to be large.
 *
 * The camera's "turn this picture" mark (EXIF orientation) is followed, the way Coil
 * follows it for the lighter copy, so the two copies stand the same way up.
 *
 * Moving pictures (GIF, animated WebP) are left to Coil's own decoders, which keep
 * them moving.
 */
class SharpDecoder(
    private val source: ImageSource,
    private val maxBytes: Long,
    private val maxSide: Int,
    private val resources: Resources
) : Decoder {

    override suspend fun decode(): DecodeResult {
        val file = source.file().toFile()
        val path = file.path

        // First only the size, which costs nothing.
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, bounds)
        val width = bounds.outWidth
        val height = bounds.outHeight
        if (width <= 0 || height <= 0) throw IllegalStateException("not a picture this phone can read")

        var sample = 1
        while (!fits(width, height, sample)) sample *= 2

        val options = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded: Bitmap? = try {
            BitmapFactory.decodeFile(path, options)
        } catch (e: OutOfMemoryError) {
            null
        }
        if (decoded == null) throw IllegalStateException("the full-size picture could not be decoded")

        val turned = turnUpright(decoded, orientationOf(file))
        // Sized in the screen's own dots, so the viewer works out its fit from its true size.
        turned.density = resources.displayMetrics.densityDpi
        return DecodeResult(BitmapDrawable(resources, turned), sample > 1)
    }

    /** Does the picture, read at 1/`sample` of its size each way, stay inside both limits? */
    private fun fits(width: Int, height: Int, sample: Int): Boolean {
        // The phone rounds a part-dot up.
        val w = (width + sample - 1) / sample
        val h = (height + sample - 1) / sample
        return w.toLong() * h.toLong() * BYTES_PER_DOT <= maxBytes && w <= maxSide && h <= maxSide
    }

    /** The camera's mark for which way up the picture goes, or "normal" when there is none. */
    private fun orientationOf(file: File): Int =
        try {
            ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        } catch (e: Exception) {
            ExifInterface.ORIENTATION_NORMAL
        }

    /** Turns (or mirrors) a picture the way its camera mark says. The picture given is let go if a new one is made. */
    private fun turnUpright(picture: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> {
                matrix.setRotate(180f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.setRotate(90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.setRotate(-90f)
                matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
            else -> return picture
        }
        val turned = try {
            Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, matrix, true)
        } catch (e: OutOfMemoryError) {
            picture.recycle()
            throw IllegalStateException("no room to turn the full-size picture upright")
        }
        if (turned !== picture) picture.recycle()
        return turned
    }

    /** Hands Coil a [SharpDecoder] for a still picture, and nothing for a moving one. */
    class Factory(
        private val maxBytes: Long,
        private val maxSide: Int,
        private val resources: Resources
    ) : Decoder.Factory {
        override fun create(result: SourceResult, options: Options, imageLoader: ImageLoader): Decoder? {
            if (moves(result.source.file().toFile())) return null
            return SharpDecoder(result.source, maxBytes, maxSide, resources)
        }

        /**
         * Is this a GIF, or a WebP that moves? Told from the first bytes of the file:
         * "GIF8" starts every GIF; a WebP starts "RIFF", four bytes of length, "WEBP",
         * and a moving one carries the "VP8X" block with its animation mark set.
         */
        private fun moves(file: File): Boolean {
            val head = ByteArray(21)
            val read = try {
                FileInputStream(file).use { stream ->
                    var total = 0
                    while (total < head.size) {
                        val got = stream.read(head, total, head.size - total)
                        if (got < 0) break
                        total += got
                    }
                    total
                }
            } catch (e: Exception) {
                return false
            }
            fun text(at: Int, word: String) = read >= at + word.length && word.indices.all { head[at + it] == word[it].code.toByte() }
            if (text(0, "GIF8")) return true
            return text(0, "RIFF") && text(8, "WEBP") && text(12, "VP8X") && read >= 21 && (head[20].toInt() and 0x02) != 0
        }
    }

    private companion object {
        /** Every dot of the finished picture takes four bytes (red, green, blue, see-through). */
        const val BYTES_PER_DOT = 4L
    }
}
