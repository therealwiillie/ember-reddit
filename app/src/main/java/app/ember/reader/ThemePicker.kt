package app.ember.reader

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ReplacementSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.isVisible
import kotlin.math.ceil

/**
 * The "Theme" page of Settings. From the top: the theme in use, large, with AMOLED small
 * beside it; four tabs (films, TV series, anime, video games); and under them the themes
 * of the chosen tab, three to a row, each as a small drawing of a post in its own
 * colours with its name underneath. A light theme has a small sun after its name.
 *
 * Choosing a theme changes the colours of the whole app at once. This page is then not
 * drawn again but only given its new colours ([recolour]), so that nothing in it moves:
 * the tab and the place in the list stay as they were. For the same reason the theme in
 * use keeps its place among the others, with a ring around it, and the top is as high as
 * the longest name needs, whichever theme is in use.
 *
 * Drawn by SettingsScreen as one of its own pages, as ChangesList is. The sums behind it
 * (how many to a row, what stays in sight) are in ThemeShelf.kt.
 */
class ThemePicker(
    private val context: Context, private var theme: Theme,
    /** Are theme decorations switched on? Asked each time a preview is drawn. */
    private val showsTouches: () -> Boolean,
    private val onChosen: (Theme) -> Unit
) {
    private val decorated: Boolean get() = showsTouches()

    private val metrics = context.resources.displayMetrics
    private val density = metrics.density
    private val fontScale = context.resources.configuration.fontScale

    /** The margin at the sides of the page (a preview has half of it in its own margin), and the space between two things. */
    private val edge = dp(14)
    private val gap = dp(12)

    /** The themes of the tab on screen. One grid for each tab, made when it is first looked at. */
    private val grids = HashMap<ThemeGroup, Grid>()
    private var tab = ThemeShelf.tabs.first()

    /** How far each tab was scrolled when it was left, while this page is open. */
    private val places = HashMap<ThemeGroup, Int>()

    private val head = Head()
    private val tabs = Tabs()
    private val sheet = Sheet()
    private val scroller = Scroller()

    /** The page itself. */
    val view: View get() = scroller

    // -------------------------------------------------------- from SettingsScreen

    /** Gets the page ready to be shown: on the tab of the theme in use, with that theme in sight. */
    fun open(theme: Theme) {
        clear()
        places.clear()
        tab = theme.group.takeIf { it in ThemeShelf.tabs } ?: ThemeShelf.tabs.first()
        recolour(theme)
        showGrid()
        scroller.show(theme)
    }

    /** Lets go of the previews. Nothing of this page is kept while it is closed. */
    fun clear() {
        for (grid in grids.values) sheet.removeView(grid)
        grids.clear()
    }

    /** Puts on other colours, and moves the ring to the theme now in use. Nothing moves. */
    fun recolour(theme: Theme) {
        this.theme = theme
        scroller.setBackgroundColor(theme.bg)
        head.recolour()
        tabs.recolour()
        for (grid in grids.values) grid.recolour()
    }

    // ------------------------------------------------------------------- the tabs

    private fun showGrid() {
        val grid = grids.getOrPut(tab) {
            Grid(Themes.all.filter { it.group == tab }).also {
                // (Under the top and the tabs, which stay over it while it is scrolled.)
                sheet.addView(it, 0)
                it.recolour()
            }
        }
        for (other in grids.values) other.isVisible = other === grid
    }

    private fun choose(group: ThemeGroup) {
        if (group == tab) return
        places[tab] = scroller.scrollY
        tab = group
        showGrid()
        tabs.recolour()
        scroller.scrollAfterLayout(ThemeShelf.afterTab(scroller.scrollY, places[group], head.height, sheet.keepsTop))
    }

    // ------------------------------------------------------------ the four pieces

    /** Scrolls the whole page, and can be told where to stand once the page has its new size. */
    private inner class Scroller : ScrollView(context) {
        private var next: Int? = null
        private var toShow: Theme? = null

        init {
            isVerticalScrollBarEnabled = false
            isFocusableInTouchMode = true
            defaultFocusHighlightEnabled = false
            addView(sheet, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
            ViewCompat.setAccessibilityPaneTitle(this, "Theme")
        }

        fun scrollAfterLayout(y: Int) {
            next = y
            toShow = null
            requestLayout()
        }

        fun show(item: Theme) {
            scrollTo(0, 0)
            next = null
            toShow = item
            requestLayout()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            sheet.screen = MeasureSpec.getSize(heightMeasureSpec)
            super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        }

        // Scrolled here, before anything is drawn: a moment later the eye would catch the jump.
        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            super.onLayout(changed, l, t, r, b)
            val y = toShow?.let { sheet.scrollToShow(it) } ?: next
            toShow = null
            next = null
            if (y != null) scrollTo(0, y)
            sheet.hold(scrollY)
        }

        // What the keys of a keyboard, or what reads the screen out, goes to is brought into
        // sight by this view. It does not know that the top and the tabs lie over the list, nor
        // that those two are always in sight.
        override fun computeScrollDeltaToGetChildRectOnScreen(rect: Rect): Int {
            if (rect.top < sheet.listTop) return if (sheet.isHeld(rect.top)) 0 else super.computeScrollDeltaToGetChildRectOnScreen(rect)
            return super.computeScrollDeltaToGetChildRectOnScreen(Rect(rect.left, maxOf(0, rect.top - sheet.covered), rect.right, rect.bottom))
        }

        override fun onScrollChanged(l: Int, t: Int, oldl: Int, oldt: Int) {
            super.onScrollChanged(l, t, oldl, oldt)
            sheet.hold(t)
        }
    }

    /** What is scrolled: the top, the tabs, and the previews under them. */
    private inner class Sheet : ViewGroup(context) {
        /** How much of the page can be seen at once. */
        var screen = 0

        /** Does the top stay in sight, or only the tabs? */
        var keepsTop = true
            private set

        init {
            addView(head)
            addView(tabs)
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val width = MeasureSpec.getSize(widthMeasureSpec)
            val across = MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY)
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            var height = 0
            for (index in 0 until childCount) {
                val child = getChildAt(index)
                if (!child.isVisible) continue
                child.measure(across, free)
                height += child.measuredHeight
            }
            keepsTop = ThemeShelf.keepsTop(head.measuredHeight, tabs.measuredHeight, screen)
            setMeasuredDimension(width, height)
        }

        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            val width = r - l
            head.layout(0, 0, width, head.measuredHeight)
            tabs.layout(0, head.bottom, width, head.bottom + tabs.measuredHeight)
            for (grid in grids.values) {
                if (grid.isVisible) grid.layout(0, tabs.bottom, width, tabs.bottom + grid.measuredHeight)
            }
        }

        /** Keeps the tabs, and where there is room the top as well, at the edge of the screen. */
        fun hold(scrolled: Int) {
            val y = maxOf(0, scrolled)
            head.translationY = if (keepsTop) y.toFloat() else 0f
            tabs.translationY = if (keepsTop) y.toFloat() else maxOf(0, y - head.height).toFloat()
        }

        /** Where the previews begin, and how much of the screen is covered once they are scrolled. */
        val listTop: Int get() = tabs.bottom
        val covered: Int get() = tabs.height + if (keepsTop) head.height else 0

        /** Is what lies here with nothing scrolled, over the previews, always in sight? */
        fun isHeld(y: Int): Boolean = keepsTop || y >= tabs.top

        fun scrollToShow(item: Theme): Int {
            val cell = grids[tab]?.cellOf(item) ?: return 0
            return ThemeShelf.toShow(listTop + cell.top, listTop + cell.bottom, covered, screen)
        }
    }

    /**
     * The theme in use: a large preview, and beside it that it is in use, its name and
     * what it is from. At the other end AMOLED, in reach from every tab. Where the
     * longest name has no room between the two previews, the words go under them.
     */
    private inner class Head : ViewGroup(context) {
        private val preview = Preview(theme)
        private val tick = ImageView(context)
        private val inUse = words(13f, bold = true)
        private val name = words(17f, bold = true)
        private val kind = words(13f)
        private val column = LinearLayout(context)
        private val plain = Cell(Themes.byId("amoled"))

        /**
         * For measuring every name there is; never shown. (A TextView without these falls over
         * when it is given other words after it has been measured.)
         */
        private val trial = words(17f, bold = true).apply {
            layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        }
        private val longestWord: Int
        private var wordsUnder = false

        /** How high the words are with the longest name, for a width they may take. */
        private var tallest = 0
        private var tallestFor = -1

        init {
            val wrap = LayoutParams.WRAP_CONTENT
            val size = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 16f, metrics).toInt()
            tick.setImageResource(R.drawable.ic_check)
            tick.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
            inUse.text = "In use"
            val line = LinearLayout(context)
            line.gravity = Gravity.CENTER_VERTICAL
            line.addView(tick, LinearLayout.LayoutParams(size, size).apply { marginEnd = dp(5) })
            line.addView(inUse, LinearLayout.LayoutParams(wrap, wrap))
            column.orientation = LinearLayout.VERTICAL
            column.gravity = Gravity.CENTER_VERTICAL
            column.addView(line, LinearLayout.LayoutParams(wrap, wrap))
            column.addView(name, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, wrap).apply { topMargin = dp(2) })
            column.addView(kind, LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, wrap).apply { topMargin = dp(2) })
            // Read out as one thing.
            column.isFocusable = false
            ViewCompat.setScreenReaderFocusable(column, true)
            addView(preview)
            addView(column)
            addView(plain)
            longestWord = Themes.all.flatMap { it.name.split(' ', '-') }.maxOf { trial.paint.measureText(it) }.toInt() + 1
        }

        // It lies over the previews that have been scrolled under it: a finger on it, or what
        // reads the screen out, must not reach one of those. (A drag still scrolls: the page
        // takes it over as soon as the finger moves.)
        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(event: MotionEvent): Boolean = true
        override fun onHoverEvent(event: MotionEvent): Boolean = true

        fun recolour() {
            setBackgroundColor(theme.bg)
            preview.show(theme, chosen = true, tick = false)
            tick.imageTintList = ColorStateList.valueOf(theme.accent)
            inUse.setTextColor(theme.accent)
            name.setTextColor(theme.text)
            name.text = theme.name
            kind.setTextColor(theme.muted)
            kind.text = ThemeShelf.kind(theme.group, theme.light)
            plain.recolour()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val width = MeasureSpec.getSize(widthMeasureSpec)
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            // (In proportion, as in the picture this was built from, but no giants on a wide screen.)
            val large = (width * 0.345f).toInt().coerceIn(dp(90), dp(160))
            preview.measure(exactly(large), exactly(heightFor(large)))
            // (With large letters the name under the small one is wider than the preview would be.)
            val small = maxOf((width * 0.25f).toInt().coerceIn(dp(80), dp(112)), plain.leastWidth)
            plain.measure(exactly(small), free)
            val between = width - edge - large - gap - gap / 2 - small - edge / 2
            wordsUnder = between < longestWord
            val room = if (wordsUnder) width - 2 * edge else between
            measureTallest(room)
            column.measure(exactly(room), exactly(tallest))
            val previews = maxOf(preview.measuredHeight, plain.measuredHeight)
            val height = if (wordsUnder) previews + dp(8) + tallest else maxOf(previews, tallest)
            setMeasuredDimension(width, height + dp(10) + dp(8))
        }

        private fun measureTallest(room: Int) {
            if (tallestFor == room) return
            tallestFor = room
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            val names = Themes.all.maxOf {
                trial.text = it.name
                trial.measure(exactly(room), free)
                trial.measuredHeight
            }
            column.measure(exactly(room), free)
            tallest = column.measuredHeight - name.measuredHeight + names
        }

        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            val start = dp(10)
            val previews = maxOf(preview.measuredHeight, plain.measuredHeight)
            val row = if (wordsUnder) previews else b - t - dp(10) - dp(8)
            fun put(child: View, x: Int, y: Int) = child.layout(x, y, x + child.measuredWidth, y + child.measuredHeight)
            put(preview, edge, start + (row - preview.measuredHeight) / 2)
            put(plain, r - l - edge / 2 - plain.measuredWidth, start + (row - plain.measuredHeight) / 2)
            if (wordsUnder) put(column, edge, start + previews + dp(8))
            else put(column, edge + preview.measuredWidth + gap, start + (row - column.measuredHeight) / 2)
        }
    }

    /** The four tabs, with a bar under the one on screen. In one row, or two by two where they do not fit. */
    private inner class Tabs : ViewGroup(context) {
        private val labels = ThemeShelf.tabs.map { group ->
            words(LETTERS).apply {
                text = ThemeShelf.title(group)
                gravity = Gravity.CENTER
                maxLines = 1
                minimumHeight = dp(48)
                setPadding(dp(4), dp(8), dp(4), dp(8))
                isClickable = true
                isFocusable = true
                setOnClickListener { choose(group) }
            }
        }
        private val margins = dp(16)
        private var spots = emptyList<ThemeShelf.Place>()
        private var rowHeight = 0
        private val paint = Paint()

        /** What each needs, always with thick letters: the tabs must not shift when another one is chosen. */
        private val needed: List<Int>

        init {
            for (label in labels) addView(label)
            setWillNotDraw(false)
            val thick = Paint(labels[0].paint).apply { typeface = Typeface.DEFAULT_BOLD }
            needed = labels.map { thick.measureText(it.text.toString()).toInt() + 1 + margins }
        }

        fun recolour() {
            setBackgroundColor(theme.bg)
            for ((index, label) in labels.withIndex()) {
                val group = ThemeShelf.tabs[index]
                val chosen = group == tab
                label.setTextColor(if (chosen) theme.accent else theme.muted)
                label.typeface = if (chosen) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                label.background = RippleDrawable(ColorStateList.valueOf(Themes.withAlpha(theme.accent, 0.2f)), null, block(0f))
                // (A reader of the screen says "selected" by itself.)
                label.isSelected = chosen
                label.contentDescription = "${label.text}, tab ${index + 1} of ${labels.size}"
            }
            invalidate()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val width = MeasureSpec.getSize(widthMeasureSpec)
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            spots = ThemeShelf.tabPlaces(needed, width - edge)
            val letters = LETTERS * ThemeShelf.tabLetters(needed, margins, width - edge)
            rowHeight = 0
            for ((label, spot) in labels.zip(spots)) {
                label.setTextSize(TypedValue.COMPLEX_UNIT_SP, letters)
                label.measure(exactly(spot.width), free)
                rowHeight = maxOf(rowHeight, label.measuredHeight)
            }
            for ((label, spot) in labels.zip(spots)) label.measure(exactly(spot.width), exactly(rowHeight))
            setMeasuredDimension(width, rowHeight * (spots.maxOf { it.row } + 1))
        }

        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            for ((label, spot) in labels.zip(spots)) {
                val x = edge / 2 + spot.left
                label.layout(x, rowHeight * spot.row, x + spot.width, rowHeight * (spot.row + 1))
            }
        }

        // Over the tabs, whose own flash under a finger would otherwise cover the bar.
        override fun dispatchDraw(canvas: Canvas) {
            super.dispatchDraw(canvas)
            paint.color = theme.line
            canvas.drawRect(0f, height - maxOf(1f, density), width.toFloat(), height.toFloat(), paint)
            val chosen = labels[ThemeShelf.tabs.indexOf(tab)]
            paint.color = theme.accent
            canvas.drawRect(chosen.left.toFloat(), chosen.bottom - 3 * density, chosen.right.toFloat(), chosen.bottom.toFloat(), paint)
        }
    }

    /** The themes of one tab, in rows. Every one in a row is as high as the highest. */
    private inner class Grid(items: List<Theme>) : ViewGroup(context) {
        private val cells = items.map { Cell(it) }
        private var columns = 3

        init {
            for (cell in cells) addView(cell)
        }

        fun cellOf(item: Theme): View? = cells.firstOrNull { it.item.id == item.id }

        fun recolour() {
            for (cell in cells) cell.recolour()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val width = MeasureSpec.getSize(widthMeasureSpec)
            val room = width - edge
            val free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
            columns = ThemeShelf.columns(room / density, fontScale)
            var height = dp(8)
            for (row in cells.chunked(columns)) {
                for (cell in row) cell.measure(exactly(room / columns), free)
                val tall = row.maxOf { it.measuredHeight }
                for (cell in row) cell.measure(exactly(room / columns), exactly(tall))
                height += tall
            }
            setMeasuredDimension(width, height + dp(24))
        }

        override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
            var y = dp(8)
            for (row in cells.chunked(columns)) {
                for ((index, cell) in row.withIndex()) {
                    val x = edge / 2 + index * cell.measuredWidth
                    cell.layout(x, y, x + cell.measuredWidth, y + cell.measuredHeight)
                }
                y += row[0].measuredHeight
            }
        }
    }

    /** One theme: its preview, and under it its name in as many lines as it takes. */
    private inner class Cell(val item: Theme) : LinearLayout(context) {
        private val preview = Preview(item)
        private val name = words(12.5f)
        private val sun: Drawable? =
            if (item.light) context.getDrawable(R.drawable.ic_sun)?.mutate() else null

        /** How wide it must be for no word of its name to be broken. */
        val leastWidth: Int get() = item.name.split(' ').maxOf { name.paint.measureText(it) }.toInt() + 1 + paddingLeft + paddingRight

        init {
            orientation = VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(8))
            isClickable = true
            isFocusable = true
            setOnClickListener { if (item.id != theme.id) onChosen(item) }
            addView(preview, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
            name.gravity = Gravity.CENTER_HORIZONTAL
            name.setPadding(0, dp(5), 0, 0)
            name.text = if (sun == null) item.name else withSun(item.name, sun)
            addView(name, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        }

        fun recolour() {
            val chosen = item.id == theme.id
            preview.show(item, chosen, tick = chosen)
            sun?.setTint(theme.muted)
            // (Not in thick letters when chosen: the name could then need another line, and push the rows below it down.)
            name.setTextColor(if (chosen) theme.accent else theme.text)
            // (For the sun: the words may have the same colour as before, and would then not be drawn again.)
            name.invalidate()
            background = RippleDrawable(ColorStateList.valueOf(Themes.withAlpha(theme.accent, 0.2f)), null, block(14f))
            contentDescription = item.name + (if (item.light) ", light theme" else "") + if (chosen) ", in use" else ""
        }
    }

    // --------------------------------------------------------------- small things

    private fun dp(value: Int): Int = (value * density).toInt()

    private fun exactly(size: Int) = View.MeasureSpec.makeMeasureSpec(size, View.MeasureSpec.EXACTLY)

    private fun words(size: Float, bold: Boolean = false) = TextView(context).apply {
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    /** A filled shape that is never seen: it only keeps the flash under a finger inside it. */
    private fun block(radius: Float) = GradientDrawable().apply {
        cornerRadius = radius * density
        setColor(Color.WHITE)
    }

    /** The name with the sign of a light theme after it, on the same line as the last word. */
    private fun withSun(name: String, sun: Drawable): CharSequence {
        // (A space that no line is broken at, then a character for the sign to stand on.)
        val words = SpannableStringBuilder(name).append('\u00A0').append('\uFFFC')
        words.setSpan(SunSpan(sun), words.length - 1, words.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        return words
    }

    /** A sign as high as the capital letters beside it, and a little more. */
    private class SunSpan(private val sun: Drawable) : ReplacementSpan() {
        private fun side(paint: Paint) = (paint.textSize * 1.05f).toInt()

        override fun getSize(paint: Paint, text: CharSequence?, start: Int, end: Int, fm: Paint.FontMetricsInt?): Int {
            // (Given by hand: a line with nothing else on it would otherwise have no height.)
            if (fm != null) paint.getFontMetricsInt(fm)
            return side(paint)
        }

        override fun draw(
            canvas: Canvas, text: CharSequence?, start: Int, end: Int,
            x: Float, top: Int, y: Int, bottom: Int, paint: Paint
        ) {
            val side = side(paint)
            val middle = y - paint.textSize * 0.36f
            sun.setBounds(0, 0, side, side)
            canvas.save()
            canvas.translate(x, middle - side / 2f)
            sun.draw(canvas)
            canvas.restore()
        }
    }

    /**
     * A small drawing of a feed in one theme's colours: the strip at the top of the page
     * with its buttons, one filled in; a post with its label, its title in two lines, the
     * vote arrows, a link and the square of a post with no picture; and the start of the
     * next one. All of it in proportion to the width.
     */
    @SuppressLint("ViewConstructor")
    private inner class Preview(private var item: Theme) : View(context) {
        private var chosen = false
        private var tick = false
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val box = RectF()
        private val path = Path()
        private val inside = Path()

        fun show(item: Theme, chosen: Boolean, tick: Boolean) {
            this.item = item
            this.chosen = chosen
            this.tick = tick
            invalidate()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val width = MeasureSpec.getSize(widthMeasureSpec)
            setMeasuredDimension(width, heightFor(width))
        }

        private fun fill(color: Int) {
            paint.style = Paint.Style.FILL
            paint.color = color
        }

        private fun stroke(color: Int, width: Float) {
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = width
            paint.color = color
        }

        /** What the theme has of its own, as far as it shows now. */
        private var touches: Touches? = null

        /** The theme's background for this box, painted once: it is a great many dots, and the grid scrolls. */
        private var ground: Bitmap? = null
        private var groundOf: Theme? = null
        private var groundHour = 0
        private fun ground(wide: Float, high: Float, u: Float): Bitmap {
            val w = maxOf(1, ceil(wide).toInt())
            val h = maxOf(1, ceil(high).toInt())
            val hour = if (item.touches?.followsClock == true) Touches.hourNow() else 0
            ground?.let { if (groundOf === item && groundHour == hour && it.width == w && it.height == h) return it }
            return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also {
                GroundDrawable.paint(Canvas(it), item, wide, high, GROUND_SCALE * u)
                ground = it
                groundOf = item
                groundHour = hour
            }
        }

        override fun onDraw(canvas: Canvas) {
            if (width <= 0 || height <= 0) return
            touches = if (item.touches != null && decorated) item.touches else null
            val touches = touches
            val ring = 2.5f * density
            val line = maxOf(1f, density)
            // Everything inside is drawn as if it were WIDE by HIGH, then scaled.
            val u = (width - 2 * ring) / WIDE
            val corner = 10f * u
            box.set(ring, ring, width - ring, height - ring)
            inside.reset()
            inside.addRoundRect(box, corner, corner, Path.Direction.CW)

            // The page shows as a strip along the top; under it the posts. (Filled with the
            // edges smooth: a clipped corner would have steps.)
            fill(item.card)
            canvas.drawPath(inside, paint)
            path.reset()
            box.set(ring, ring, width - ring, ring + STRIP * u)
            path.addRoundRect(box, floatArrayOf(corner, corner, corner, corner, 0f, 0f, 0f, 0f), Path.Direction.CW)
            // (Behind the posts only, and inside the round corners at the foot.)
            if (touches?.ground?.isNotEmpty() == true) {
                canvas.save()
                canvas.clipPath(inside)
                canvas.translate(ring, ring + STRIP * u)
                canvas.drawBitmap(ground(width - 2 * ring, height - 2 * ring - STRIP * u, u), 0f, 0f, null)
                canvas.restore()
            }
            fill(item.bg)
            canvas.drawPath(path, paint)

            canvas.save()
            canvas.translate(ring, ring)
            canvas.scale(u, u)
            // The thin lines stay as thin as they are everywhere else in the app.
            val hair = line / u
            // The buttons under the title bar: the first is the one in use.
            bar(canvas, 8f, 6f, 22f, 7.5f, item.accent)
            stroke(item.line, hair)
            for (x in floatArrayOf(34.5f, 56.5f)) {
                box.set(x, 6f + hair / 2, x + 18f, 13.5f - hair / 2)
                canvas.drawRoundRect(box, 4f, 4f, paint)
            }
            fill(item.line)
            canvas.drawRect(0f, STRIP - hair / 2, WIDE, STRIP + hair / 2, paint)
            // The theme's own sign for a favourite, where it has one.
            // (Not on the box that has the tick of the theme in use in that corner.)
            if (!tick) touches?.favourite?.let { mark(canvas, 98f, 9.75f, 11f, it.on, item.accent) }
            // A post: its label, the small print beside it, the title in two lines.
            bar(canvas, 8f, 25f, 19f, 3.5f, item.accent)
            bar(canvas, 30.5f, 25f, 15.5f, 3.5f, item.muted)
            bar(canvas, 8f, 32f, 64f, 4f, item.text)
            bar(canvas, 8f, 39f, 40f, 4f, item.text)
            // The votes, and a link.
            arrow(canvas, 12f, 52f, up = true, item.up)
            bar(canvas, 21.5f, 50.3f, 11.5f, 3.5f, item.muted)
            arrow(canvas, 41f, 52f, up = false, item.down)
            bar(canvas, 51f, 50.3f, 17.5f, 3.5f, item.link)
            // The square of a post with no picture, with its arrow.
            fill(item.raised)
            box.set(83f, 24.5f, 104f, 45.5f)
            canvas.drawRoundRect(box, 3.5f, 3.5f, paint)
            stroke(item.sign, 1.7f)
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeJoin = Paint.Join.ROUND
            path.reset()
            path.moveTo(90.2f, 38.3f)
            path.lineTo(96.8f, 31.7f)
            path.moveTo(91.8f, 31.7f)
            path.lineTo(96.8f, 31.7f)
            path.lineTo(96.8f, 36.7f)
            canvas.drawPath(path, paint)
            // The next post begins.
            fill(item.line)
            canvas.drawRect(0f, 59f - hair / 2, WIDE, 59f + hair / 2, paint)
            bar(canvas, 8f, 64.5f, 17.5f, 3.5f, item.accent)
            bar(canvas, 29f, 64.5f, 22.5f, 3.5f, item.muted)
            canvas.restore()

            // The edge: a hairline, so that a black theme shows up on a black page, or a
            // ring when this is the theme in use.
            if (!chosen) {
                box.set(ring, ring, width - ring, height - ring)
                stroke(theme.line, line)
                canvas.drawRoundRect(box, corner, corner, paint)
                return
            }
            box.set(ring / 2, ring / 2, width - ring / 2, height - ring / 2)
            stroke(theme.accent, ring)
            canvas.drawRoundRect(box, corner + ring / 2, corner + ring / 2, paint)
            if (!tick) return
            // The tick in the corner, clear of the buttons and of the square.
            val x = width - ring - 11f * density
            val y = ring + 11f * density
            fill(theme.accent)
            canvas.drawCircle(x, y, 8f * density, paint)
            stroke(theme.onAccent, 1.8f * density)
            path.reset()
            path.moveTo(x - 3.6f * density, y + 0.3f * density)
            path.lineTo(x - 1.1f * density, y + 2.7f * density)
            path.lineTo(x + 3.8f * density, y - 2.5f * density)
            canvas.drawPath(path, paint)
        }

        /** A line with rounded ends, standing for a line of text or a button. */
        private fun bar(canvas: Canvas, left: Float, top: Float, width: Float, height: Float, color: Int) {
            fill(color)
            box.set(left, top, left + width, top + height)
            canvas.drawRoundRect(box, height / 2, height / 2, paint)
        }

        /** A vote arrow: a triangle on a short stem, pointing up or down. */
        /** A sign of the theme's own, its middle at x, y. */
        private fun mark(canvas: Canvas, x: Float, y: Float, side: Float, strokes: List<Touches.Stroke>, color: Int, turned: Boolean = false) {
            canvas.save()
            canvas.translate(x, y)
            if (turned) canvas.rotate(180f)
            canvas.scale(side / MarkDrawable.FIELD, side / MarkDrawable.FIELD)
            canvas.translate(-MarkDrawable.FIELD / 2, -MarkDrawable.FIELD / 2)
            paint.color = color
            paint.strokeCap = Paint.Cap.ROUND
            paint.strokeJoin = Paint.Join.ROUND
            MarkDrawable.draw(canvas, strokes, strokes.map { MarkDrawable.path(it.path) }, paint)
            canvas.restore()
        }

        private fun arrow(canvas: Canvas, x: Float, y: Float, up: Boolean, color: Int) {
            val touches = touches
            val own = if (up) touches?.up else touches?.down ?: touches?.up
            if (own != null) {
                mark(canvas, x, y, 9.5f, own.on, color, turned = !up && touches?.down == null)
                return
            }
            val s = 4f
            val way = if (up) -1f else 1f
            path.reset()
            path.moveTo(x, y + way * s)
            path.lineTo(x - s, y)
            path.lineTo(x - s * 0.4f, y)
            path.lineTo(x - s * 0.4f, y - way * s * 0.8f)
            path.lineTo(x + s * 0.4f, y - way * s * 0.8f)
            path.lineTo(x + s * 0.4f, y)
            path.lineTo(x + s, y)
            path.close()
            fill(color)
            canvas.drawPath(path, paint)
        }
    }

    private companion object {
        /** The size a preview is drawn in, before it is scaled; and how much of that the strip at the top takes. */
        const val WIDE = 112f
        const val HIGH = 74f
        const val STRIP = 19f

        /** How much of a preview one dp of a theme's background takes. */
        const val GROUND_SCALE = 0.234f

        /** How large the letters on the tabs are, in sp. */
        const val LETTERS = 14.5f
    }

    private fun heightFor(width: Int): Int {
        val ring = 5 * density
        return ((width - ring) * HIGH / WIDE + ring).toInt()
    }
}
