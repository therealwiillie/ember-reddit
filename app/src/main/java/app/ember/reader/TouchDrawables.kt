package app.ember.reader

import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import kotlin.math.roundToInt

/** A theme's own sign (see [Touches.Mark]), drawn the way the app's other icons are: 24 by 24, in whatever tint it is given. */
class MarkDrawable(private val strokes: List<Touches.Stroke>, density: Float) : Drawable() {
    private val side = (FIELD * density).roundToInt()
    private val paths = strokes.map { path(it.path) }
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
    }
    private var tint: ColorFilter? = null
    private var filter: ColorFilter? = null

    override fun getIntrinsicWidth(): Int = side
    override fun getIntrinsicHeight(): Int = side

    override fun draw(canvas: Canvas) {
        val box = bounds
        if (box.isEmpty) return
        paint.colorFilter = filter ?: tint
        canvas.save()
        canvas.translate(box.left.toFloat(), box.top.toFloat())
        canvas.scale(box.width() / FIELD, box.height() / FIELD)
        draw(canvas, strokes, paths, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        filter = colorFilter
        invalidateSelf()
    }

    override fun setTintList(tint: ColorStateList?) {
        this.tint = tint?.let { PorterDuffColorFilter(it.defaultColor, PorterDuff.Mode.SRC_IN) }
        invalidateSelf()
    }

    @Deprecated("Android no longer asks")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT

    companion object {
        /** The side of the field every sign is drawn on. */
        const val FIELD = 24f

        private val PIECE = Regex("([MLCZ])([^MLCZ]*)")

        /** The signs read so far: a list with a sign in every row asks for the same ones again and again. (Main thread only; nobody changes them.) */
        private val known = HashMap<String, Path>()

        /** A path written with M, L, C and Z, as one Android can draw. */
        fun path(written: String): Path = known.getOrPut(written) { read(written) }

        private fun read(written: String): Path {
            val out = Path()
            for (piece in PIECE.findAll(written)) {
                val n = piece.groupValues[2].trim().split(' ').filter { it.isNotEmpty() }.map { it.toFloat() }
                when (piece.groupValues[1]) {
                    "M" -> out.moveTo(n[0], n[1])
                    "L" -> out.lineTo(n[0], n[1])
                    "C" -> out.cubicTo(n[0], n[1], n[2], n[3], n[4], n[5])
                    else -> out.close()
                }
            }
            return out
        }

        /** Draws a sign on its field of 24 by 24. */
        fun draw(canvas: Canvas, strokes: List<Touches.Stroke>, paths: List<Path>, paint: Paint) {
            for ((index, one) in strokes.withIndex()) {
                paint.style = if (one.width > 0f) Paint.Style.STROKE else Paint.Style.FILL
                paint.strokeWidth = one.width
                canvas.drawPath(paths[index], paint)
            }
        }
    }
}

/** An element's tile, as on a chart of them: its symbol, and its number small in the corner. */
class TileDrawable(private val tile: Elements.Tile, private val density: Float) : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    override fun draw(canvas: Canvas) {
        val box = bounds
        if (box.isEmpty) return
        val side = box.width() / 30f
        canvas.save()
        canvas.translate(box.left.toFloat(), box.top.toFloat())
        canvas.scale(side, side)
        paint.color = Color.parseColor(tile.colour)
        canvas.drawRoundRect(0f, 0f, 30f, 30f, 4f, 4f, paint)
        paint.color = Color.WHITE
        paint.typeface = Typeface.DEFAULT_BOLD
        paint.textAlign = Paint.Align.CENTER
        paint.textSize = 15f
        canvas.drawText(tile.symbol, 15f, if (tile.number > 0) 23f else 20.4f, paint)
        if (tile.number > 0) {
            paint.textAlign = Paint.Align.LEFT
            paint.textSize = 7.5f
            canvas.drawText(tile.number.toString(), 3f, 8.6f, paint)
        }
        canvas.restore()
    }

    override fun getIntrinsicWidth(): Int = (30 * density).roundToInt()
    override fun getIntrinsicHeight(): Int = (30 * density).roundToInt()
    override fun setAlpha(alpha: Int) = Unit
    override fun setColorFilter(colorFilter: ColorFilter?) = Unit

    @Deprecated("Android no longer asks")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

/**
 * A theme's still background (see [Touches.ground]) for the app's own left menu: the very
 * same as behind posts on the Reddit pages. It is painted once, at half size, and after that
 * only copied to the screen, so the list in front of it scrolls as over a plain colour.
 */
class GroundDrawable(private val theme: Theme, private val density: Float) : Drawable() {
    private var painted: Bitmap? = null
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

    override fun onBoundsChange(bounds: Rect) {
        if (painted?.width != half(bounds.width()) || painted?.height != half(bounds.height())) painted = null
    }

    override fun draw(canvas: Canvas) {
        val box = bounds
        if (box.isEmpty) return
        val picture = painted ?: Bitmap.createBitmap(half(box.width()), half(box.height()), Bitmap.Config.ARGB_8888).also {
            paint(Canvas(it), theme, it.width.toFloat(), it.height.toFloat(), density / 2)
            painted = it
        }
        canvas.drawBitmap(picture, null, box, paint)
    }

    private fun half(size: Int) = maxOf(1, size / 2)

    override fun setAlpha(alpha: Int) = Unit
    override fun setColorFilter(colorFilter: ColorFilter?) = Unit

    @Deprecated("Android no longer asks")
    override fun getOpacity(): Int = PixelFormat.OPAQUE

    companion object {
        /**
         * Paints a theme's background. `dp` is how many pixels one dp takes.
         * The title bar's colour runs into it from the top.
         */
        fun paint(canvas: Canvas, theme: Theme, width: Float, height: Float, dp: Float) {
            val brush = Paint(Paint.ANTI_ALIAS_FLAG).apply { isDither = true }
            brush.color = theme.card
            canvas.drawRect(0f, 0f, width, height, brush)
            // The first is on top, so the last is painted first.
            for (layer in theme.touches?.groundAt(Touches.hourNow()).orEmpty().asReversed()) when (layer) {
                is Touches.Glow -> glow(canvas, layer, width, height, brush)
                is Touches.Dots -> dots(canvas, layer, width, height, dp, brush)
                is Touches.Row -> with(layer) { pictures(canvas, colour, strength, picture, wide, high, line, true, width, height, dp, brush) }
                is Touches.Tile -> with(layer) { pictures(canvas, colour, strength, picture, wide, high, line, false, width, height, dp, brush) }
                is Touches.Rings -> rings(canvas, layer, width, height, dp, brush)
            }
            brush.color = Color.BLACK
            for (far in Touches.TOP_DP) {
                brush.shader = LinearGradient(0f, 0f, 0f, far * dp, theme.bg, Themes.withAlpha(theme.bg, 0f), Shader.TileMode.CLAMP)
                canvas.drawRect(0f, 0f, width, far * dp, brush)
            }
        }

        private fun glow(canvas: Canvas, glow: Touches.Glow, width: Float, height: Float, brush: Paint) {
            val colour = Color.parseColor(glow.colour)
            val full = Themes.withAlpha(colour, glow.strength / 100f)
            val place = Matrix().apply {
                setScale(glow.wide / 100f * width, glow.high / 100f * height)
                postTranslate(glow.x / 100f * width, glow.y / 100f * height)
            }
            // (The paint's own colour counts too, by how solid it is.)
            brush.color = Color.BLACK
            brush.shader = RadialGradient(
                0f, 0f, 1f, intArrayOf(full, full, Themes.withAlpha(colour, 0f)),
                floatArrayOf(0f, glow.core / 100f, 1f), Shader.TileMode.CLAMP
            ).apply { setLocalMatrix(place) }
            canvas.drawRect(0f, 0f, width, height, brush)
            brush.shader = null
        }

        /** One picture side by side, along the foot only or from the top of the screen down. */
        private fun pictures(
            canvas: Canvas, colour: String, strength: Int, path: String, wide: Int, high: Int, line: Double,
            footOnly: Boolean, width: Float, height: Float, dp: Float, brush: Paint
        ) {
            brush.color = Themes.withAlpha(Color.parseColor(colour), strength / 100f)
            if (line > 0) {
                brush.style = Paint.Style.STROKE
                brush.strokeWidth = line.toFloat()
                brush.strokeCap = Paint.Cap.ROUND
                brush.strokeJoin = Paint.Join.ROUND
            }
            val picture = MarkDrawable.path(path)
            var y = if (footOnly) height - high * dp else 0f
            while (y < height) {
                var x = 0f
                while (x < width) {
                    canvas.save()
                    canvas.translate(x, y)
                    canvas.scale(dp, dp)
                    canvas.clipRect(0f, 0f, wide.toFloat(), high.toFloat())
                    canvas.drawPath(picture, brush)
                    canvas.restore()
                    x += wide * dp
                }
                y += high * dp
            }
            brush.style = Paint.Style.FILL
        }

        private fun rings(canvas: Canvas, rings: Touches.Rings, width: Float, height: Float, dp: Float, brush: Paint) {
            brush.color = Themes.withAlpha(Color.parseColor(rings.colour), rings.strength / 100f)
            brush.style = Paint.Style.STROKE
            canvas.save()
            canvas.translate(width / 2, height + rings.below * dp)
            canvas.scale(dp, dp)
            // (In one path, so that lines that cross are no darker there.)
            val thin = Path()
            rings.lines { x1, y1, x2, y2 ->
                thin.moveTo(x1.toFloat(), y1.toFloat())
                thin.lineTo(x2.toFloat(), y2.toFloat())
            }
            brush.strokeWidth = 1.3f
            canvas.drawPath(thin, brush)
            brush.strokeWidth = 1.8f
            for (ring in 1..rings.count) canvas.drawCircle(0f, 0f, rings.step * ring.toFloat(), brush)
            canvas.restore()
            brush.style = Paint.Style.FILL
        }

        private fun dots(canvas: Canvas, dots: Touches.Dots, width: Float, height: Float, dp: Float, brush: Paint) {
            brush.color = Themes.withAlpha(Color.parseColor(dots.colour), dots.strength / 100f)
            dots.each { x, y, radius ->
                val across = x.toFloat() * dp
                val down = (y.toFloat() + dots.inset) * dp
                canvas.drawCircle(
                    if (dots.right) width - across else across,
                    if (dots.bottom) height - down else down,
                    radius.toFloat() * dp, brush
                )
            }
        }
    }
}
