package com.medialocker.app.ui.theme

import android.graphics.ColorMatrix as AndroidColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.RenderEffect
import android.graphics.Shader
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.os.Build
import android.view.Surface
import android.view.TextureView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.abs
import coil.compose.AsyncImage
import com.medialocker.app.core.domain.AppearanceLogic
import com.medialocker.app.core.domain.MediaStatus
import com.medialocker.app.core.domain.MediaType
import com.medialocker.app.data.db.UserMediaEntity
import com.medialocker.app.data.tracking.AppearancePrefs
import java.io.File

data class MLockerPalette(
    val id: String,
    val name: String,
    val tagline: String,
    val bgMain: Color,
    val bgNav: Color,
    val bgSubtle: Color,
    val bgElevated: Color,
    val bgHover: Color,
    val bgInput: Color,
    val borderSubtle: Color,
    val borderStrong: Color,
    val accent: Color,
    val accentHover: Color,
    val accentMuted: Color,
    val textMain: Color,
    val textSecondary: Color,
    val textMuted: Color,
    val success: Color,
    val warning: Color,
    val error: Color,
)

/**
 * Original architectural octagonal archival mark for MLocker.
 * Adapts its accent and frame colors dynamically to the active palette.
 */
@Composable
fun MLockerBookmarkLogo(
    modifier: Modifier = Modifier,
    accentColor: Color = MLockerColors.Accent,
    bgColor: Color = MLockerColors.BgNav,
) {
    val textColor = MLockerColors.TextMain
    Canvas(modifier = modifier) {
        val sx = size.width / 256f
        val sy = size.height / 256f
        val octagon = Path().apply {
            moveTo(70f * sx, 16f * sy)
            lineTo(186f * sx, 16f * sy)
            lineTo(240f * sx, 70f * sy)
            lineTo(240f * sx, 186f * sy)
            lineTo(186f * sx, 240f * sy)
            lineTo(70f * sx, 240f * sy)
            lineTo(16f * sx, 186f * sy)
            lineTo(16f * sx, 70f * sy)
            close()
        }
        drawPath(octagon, color = bgColor)
        drawPath(
            octagon,
            color = accentColor,
            style = androidx.compose.ui.graphics.drawscope.Stroke(width = 14f * minOf(sx, sy)),
        )
        val leftStroke = Path().apply {
            moveTo(68f * sx, 182f * sy)
            lineTo(68f * sx, 74f * sy)
            lineTo(97f * sx, 74f * sy)
            lineTo(125f * sx, 115f * sy)
            lineTo(108f * sx, 140f * sy)
            lineTo(95f * sx, 121f * sy)
            lineTo(95f * sx, 182f * sy)
            close()
        }
        drawPath(leftStroke, color = textColor)
        val rightLeg = Path().apply {
            moveTo(188f * sx, 110f * sy)
            lineTo(188f * sx, 182f * sy)
            lineTo(161f * sx, 182f * sy)
            lineTo(161f * sx, 149f * sy)
            close()
        }
        drawPath(rightLeg, color = textColor)
        val diagStroke = Path().apply {
            moveTo(159f * sx, 74f * sy)
            lineTo(188f * sx, 74f * sy)
            lineTo(188f * sx, 98f * sy)
            lineTo(128f * sx, 182f * sy)
            lineTo(108f * sx, 152f * sy)
            close()
        }
        drawPath(diagStroke, color = accentColor)
    }
}

val MLOCKER_PALETTES: List<MLockerPalette> = listOf(
    MLockerPalette(
        id = "midnight-amber",
        name = "Midnight Amber",
        tagline = "Warm charcoal with muted brass",
        bgMain = Color(0xFF171614),
        bgNav = Color(0xFF1D1B18),
        bgSubtle = Color(0xFF24221F),
        bgElevated = Color(0xFF302D28),
        bgHover = Color(0xFF36322C),
        bgInput = Color(0xFF141311),
        borderSubtle = Color(0xFF38352F),
        borderStrong = Color(0xFF514B40),
        accent = Color(0xFFC9A66B),
        accentHover = Color(0xFFDDBB80),
        accentMuted = Color(0xFF3D3323),
        textMain = Color(0xFFEAE5DB),
        textSecondary = Color(0xFFA49D91),
        textMuted = Color(0xFF777166),
        success = Color(0xFF91A888),
        warning = Color(0xFFD1AB67),
        error = Color(0xFFC47B75),
    ),
    MLockerPalette(
        id = "obsidian-blue",
        name = "Obsidian Blue",
        tagline = "Cool slate with steel-blue accents",
        bgMain = Color(0xFF12151B),
        bgNav = Color(0xFF161A22),
        bgSubtle = Color(0xFF1C212B),
        bgElevated = Color(0xFF252C38),
        bgHover = Color(0xFF2D3544),
        bgInput = Color(0xFF0F1217),
        borderSubtle = Color(0xFF313948),
        borderStrong = Color(0xFF465165),
        accent = Color(0xFF7AA2C8),
        accentHover = Color(0xFF94B7D9),
        accentMuted = Color(0xFF223142),
        textMain = Color(0xFFE4E8EE),
        textSecondary = Color(0xFF9AA4B4),
        textMuted = Color(0xFF6F7887),
        success = Color(0xFF7EAB92),
        warning = Color(0xFFCFA968),
        error = Color(0xFFC4777A),
    ),
    MLockerPalette(
        id = "forest-noir",
        name = "Forest Noir",
        tagline = "Deep pine with sage brass",
        bgMain = Color(0xFF131715),
        bgNav = Color(0xFF171C19),
        bgSubtle = Color(0xFF1E2420),
        bgElevated = Color(0xFF272F2A),
        bgHover = Color(0xFF2F3933),
        bgInput = Color(0xFF101412),
        borderSubtle = Color(0xFF333D37),
        borderStrong = Color(0xFF48564D),
        accent = Color(0xFF8FAE88),
        accentHover = Color(0xFFA7C2A0),
        accentMuted = Color(0xFF28342A),
        textMain = Color(0xFFE6EAE4),
        textSecondary = Color(0xFF9FA89C),
        textMuted = Color(0xFF727B70),
        success = Color(0xFF8DB189),
        warning = Color(0xFFC8A86B),
        error = Color(0xFFC27B76),
    ),
    MLockerPalette(
        id = "burgundy-cinema",
        name = "Burgundy Cinema",
        tagline = "Velvet noir with dusty rose",
        bgMain = Color(0xFF181314),
        bgNav = Color(0xFF1E1719),
        bgSubtle = Color(0xFF261E20),
        bgElevated = Color(0xFF32272A),
        bgHover = Color(0xFF3B2E32),
        bgInput = Color(0xFF140F10),
        borderSubtle = Color(0xFF3E3034),
        borderStrong = Color(0xFF564449),
        accent = Color(0xFFC4848B),
        accentHover = Color(0xFFD69CA2),
        accentMuted = Color(0xFF3B2528),
        textMain = Color(0xFFEDE5E3),
        textSecondary = Color(0xFFAC9D9A),
        textMuted = Color(0xFF7D706D),
        success = Color(0xFF8FA88B),
        warning = Color(0xFFD0A96A),
        error = Color(0xFFCE7372),
    ),
    MLockerPalette(
        id = "graphite-minimal",
        name = "Graphite Minimal",
        tagline = "Matte graphite with stone silver",
        bgMain = Color(0xFF151617),
        bgNav = Color(0xFF1A1B1D),
        bgSubtle = Color(0xFF212325),
        bgElevated = Color(0xFF2B2D30),
        bgHover = Color(0xFF33363A),
        bgInput = Color(0xFF121314),
        borderSubtle = Color(0xFF36393D),
        borderStrong = Color(0xFF4C5056),
        accent = Color(0xFFB8B4AA),
        accentHover = Color(0xFFCEC9BF),
        accentMuted = Color(0xFF323230),
        textMain = Color(0xFFEAEAE8),
        textSecondary = Color(0xFFA0A09C),
        textMuted = Color(0xFF747470),
        success = Color(0xFF8DA889),
        warning = Color(0xFFC9A86A),
        error = Color(0xFFC27A76),
    ),
)

fun paletteById(id: String?): MLockerPalette =
    MLOCKER_PALETTES.firstOrNull { it.id == id } ?: MLOCKER_PALETTES.first()

fun categoryColor(mediaTypeWire: String): Color = when (mediaTypeWire.lowercase()) {
    "movie" -> Color(0xFFC58B74)
    "tv" -> Color(0xFF8B9FBD)
    "anime" -> Color(0xFFB99AC7)
    "manga" -> Color(0xFFC6A675)
    "novel", "book" -> Color(0xFF91A888)
    "game" -> Color(0xFF79ABA6)
    else -> MLockerColors.Accent
}

object MLockerColors {
    var activePalette: MLockerPalette by mutableStateOf(MLOCKER_PALETTES.first())

    val BgMain: Color get() = activePalette.bgMain
    val BgNav: Color get() = activePalette.bgNav
    val BgElevated: Color get() = activePalette.bgElevated
    val BgSubtle: Color get() = activePalette.bgSubtle
    val BgInput: Color get() = activePalette.bgInput

    val TextMain: Color get() = activePalette.textMain
    val TextSecondary: Color get() = activePalette.textSecondary
    val TextMuted: Color get() = activePalette.textMuted

    val Accent: Color get() = activePalette.accent
    val AccentHover: Color get() = activePalette.accentHover
    val AccentSoft: Color get() = activePalette.accent.copy(alpha = 0.14f)
    val AccentBorder: Color get() = activePalette.accent.copy(alpha = 0.36f)
    val AccentContrast: Color get() = activePalette.bgMain

    val Divider: Color get() = activePalette.borderSubtle
    val BorderSubtle: Color get() = activePalette.borderSubtle
    val BorderStrong: Color get() = activePalette.borderStrong

    val StatusPlan: Color get() = Color(0xFF9E988E)
    val StatusProgress: Color get() = activePalette.accent
    val StatusCompleted: Color get() = activePalette.success
    val StatusOnHold: Color get() = activePalette.warning
    val StatusDropped: Color get() = activePalette.error
}

object MLockerAppearance {
    var active: AppearancePrefs by mutableStateOf(AppearancePrefs())

    val tintColor: Color?
        get() = AppearanceLogic.resolveTintHex(active.tintId, active.customTintHex)?.let { parseHexColor(it, Color.Transparent) }

    val hasImage: Boolean
        get() = !active.backgroundImagePath.isNullOrBlank() && File(active.backgroundImagePath!!).exists()

    val isBgActive: Boolean
        get() = hasImage || tintColor != null

    val isGlassMode: Boolean
        get() = isBgActive && active.glassmorphism

    val polarity: String
        get() = AppearanceLogic.resolveGlassPolarity(active.textColorMode, active.customTextHex)

    private val glassRgb: Color
        get() = if (polarity == "light") Color(0xFFF8FAFC) else Color(0xFF0E1016)

    private val borderRgb: Color
        get() = if (polarity == "light") Color(0xFF0F172A) else Color.White

    fun screenBg(fallback: Color): Color =
        if (isBgActive) Color.Transparent else fallback

    fun navColor(fallback: Color): Color {
        if (!isBgActive) return fallback
        val wash = active.surfaceWash / 100f
        return if (isGlassMode) {
            val alpha = if (polarity == "light") 0.38f + wash * 0.52f else 0.24f + wash * 0.58f
            glassRgb.copy(alpha = alpha.coerceIn(0f, 0.94f))
        } else {
            fallback.copy(alpha = wash.coerceIn(0.20f, 0.95f))
        }
    }

    fun cardColor(fallback: Color, elevated: Boolean = false): Color {
        if (!isBgActive) return fallback
        val wash = active.surfaceWash / 100f
        return if (isGlassMode) {
            val alpha = when {
                elevated && polarity == "light" -> 0.48f + wash * 0.46f
                elevated -> 0.36f + wash * 0.52f
                polarity == "light" -> 0.32f + wash * 0.54f
                else -> 0.18f + wash * 0.62f
            }
            glassRgb.copy(alpha = alpha.coerceIn(0f, 0.94f))
        } else {
            val alpha = if (elevated) (wash + 0.12f) else wash
            fallback.copy(alpha = alpha.coerceIn(0.20f, 0.95f))
        }
    }

    fun cardBorder(fallback: Color, elevated: Boolean = false): Color {
        if (!isGlassMode) return fallback
        return borderRgb.copy(alpha = if (elevated) 0.22f else 0.16f)
    }
}

@Composable
fun MLockerAppearanceBackdrop(appearance: AppearancePrefs) {
    val bgPath = appearance.backgroundImagePath
    val hasImg = !bgPath.isNullOrBlank() && File(bgPath).exists()
    val tintHex = AppearanceLogic.resolveTintHex(appearance.tintId, appearance.customTintHex)
    if (!hasImg && tintHex == null) return

    val effectiveKind = if (hasImg) {
        val inferred = AppearanceLogic.inferBackdropMediaKind(null, bgPath)
        if (appearance.mediaKind != "image") appearance.mediaKind else inferred ?: "image"
    } else {
        "image"
    }
    val isLightGlass = AppearanceLogic.resolveGlassPolarity(appearance.textColorMode, appearance.customTextHex) == "light"
    val blurDp = (appearance.frost * 0.16f).dp
    val satFactor = (appearance.saturation * 1.8f / 100f).coerceIn(0f, 1.8f)
    val colorMatrix = remember(satFactor) {
        ColorMatrix().apply { setToSaturation(satFactor) }
    }
    val tintColor = tintHex?.let { parseHexColor(it, Color(0xFF0B0D14)) }
        ?: if (isLightGlass) Color(0xFFF8FAFC) else Color(0xFF0B0D14)
    val tintAlpha = if (hasImg) {
        (appearance.tint / 100f) * if (appearance.glassmorphism) 0.48f else 0.68f
    } else {
        (appearance.tint / 100f) * 0.42f
    }

    Box(modifier = Modifier.fillMaxSize().clipToBounds()) {
        if (hasImg && bgPath != null) {
            if (effectiveKind == "video") {
                val blurPx = with(LocalDensity.current) { blurDp.toPx() }
                key(bgPath) {
                    LoopingBackdropVideo(
                        filePath = bgPath,
                        blurPx = blurPx,
                        satFactor = satFactor,
                        paused = appearance.videoPaused,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            } else {
                AsyncImage(
                    model = File(bgPath),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    colorFilter = ColorFilter.colorMatrix(colorMatrix),
                    modifier = Modifier
                        .fillMaxSize()
                        .then(if (blurDp > 0.dp) Modifier.blur(blurDp) else Modifier),
                )
            }
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(tintColor.copy(alpha = tintAlpha.coerceIn(0f, 0.92f))),
        )
        if (hasImg && appearance.glassmorphism) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            colors = if (isLightGlass) {
                                listOf(Color.White.copy(alpha = 0.16f), Color(0xFFF1F5F9).copy(alpha = 0.42f))
                            } else {
                                listOf(Color(0xFF080A10).copy(alpha = 0.18f), Color(0xFF080A10).copy(alpha = 0.54f))
                            },
                        ),
                    ),
            )
        }
    }
}

private fun applyCenterCropTransform(
    view: TextureView,
    viewW: Int,
    viewH: Int,
    videoW: Int,
    videoH: Int,
) {
    if (viewW <= 0 || viewH <= 0 || videoW <= 0 || videoH <= 0) return
    val scaleX = viewW.toFloat() / videoW.toFloat()
    val scaleY = viewH.toFloat() / videoH.toFloat()
    val maxScale = maxOf(scaleX, scaleY)
    val sx = (videoW.toFloat() * maxScale) / viewW.toFloat()
    val sy = (videoH.toFloat() * maxScale) / viewH.toFloat()
    val matrix = Matrix().apply {
        setScale(sx, sy, viewW / 2f, viewH / 2f)
    }
    view.setTransform(matrix)
}

@Composable
private fun LoopingBackdropVideo(
    filePath: String,
    blurPx: Float,
    satFactor: Float,
    paused: Boolean,
    modifier: Modifier = Modifier,
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    var isResumed by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    var isPrepared by remember { mutableStateOf(false) }
    var videoW by remember { mutableIntStateOf(0) }
    var videoH by remember { mutableIntStateOf(0) }
    val playerHolder = remember { arrayOfNulls<MediaPlayer>(1) }
    val surfaceHolder = remember { arrayOfNulls<Surface>(1) }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> isResumed = true
                Lifecycle.Event.ON_PAUSE, Lifecycle.Event.ON_STOP -> isResumed = false
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            runCatching { playerHolder[0]?.stop() }
            runCatching { playerHolder[0]?.release() }
            playerHolder[0] = null
            runCatching { surfaceHolder[0]?.release() }
            surfaceHolder[0] = null
        }
    }

    LaunchedEffect(isPrepared, isResumed, paused) {
        val mp = playerHolder[0] ?: return@LaunchedEffect
        if (!isPrepared) return@LaunchedEffect
        if (isResumed && !paused) {
            runCatching { if (!mp.isPlaying) mp.start() }
        } else {
            runCatching { if (mp.isPlaying) mp.pause() }
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            TextureView(ctx).apply {
                val textureView = this
                isOpaque = false
                surfaceTextureListener = object : TextureView.SurfaceTextureListener {
                    override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
                        runCatching {
                            val surface = Surface(surfaceTexture)
                            surfaceHolder[0] = surface
                            val mp = MediaPlayer().apply {
                                setSurface(surface)
                                setDataSource(filePath)
                                isLooping = true
                                setVolume(0f, 0f)
                                setOnVideoSizeChangedListener { _, w, h ->
                                    videoW = w
                                    videoH = h
                                    applyCenterCropTransform(textureView, textureView.width, textureView.height, w, h)
                                }
                                setOnPreparedListener {
                                    it.setVolume(0f, 0f)
                                    it.isLooping = true
                                    videoW = it.videoWidth
                                    videoH = it.videoHeight
                                    applyCenterCropTransform(textureView, textureView.width, textureView.height, it.videoWidth, it.videoHeight)
                                    isPrepared = true
                                }
                                setOnErrorListener { _, _, _ ->
                                    isPrepared = false
                                    true
                                }
                                prepareAsync()
                            }
                            playerHolder[0] = mp
                        }
                    }

                    override fun onSurfaceTextureSizeChanged(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
                        applyCenterCropTransform(textureView, width, height, videoW, videoH)
                    }

                    override fun onSurfaceTextureDestroyed(surfaceTexture: SurfaceTexture): Boolean {
                        isPrepared = false
                        runCatching { playerHolder[0]?.stop() }
                        runCatching { playerHolder[0]?.release() }
                        playerHolder[0] = null
                        runCatching { surfaceHolder[0]?.release() }
                        surfaceHolder[0] = null
                        return true
                    }

                    override fun onSurfaceTextureUpdated(surfaceTexture: SurfaceTexture) = Unit
                }
            }
        },
        update = { view ->
            val bleedScale = if (blurPx > 0.5f) 1.06f else 1f
            view.scaleX = bleedScale
            view.scaleY = bleedScale
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val satEffect = if (abs(satFactor - 1f) > 0.01f) {
                    val cm = AndroidColorMatrix().apply { setSaturation(satFactor) }
                    RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(cm))
                } else {
                    null
                }
                val blurEffect = if (blurPx > 0.5f) {
                    RenderEffect.createBlurEffect(blurPx, blurPx, Shader.TileMode.CLAMP)
                } else {
                    null
                }
                val combined = when {
                    blurEffect != null && satEffect != null -> RenderEffect.createChainEffect(blurEffect, satEffect)
                    blurEffect != null -> blurEffect
                    else -> satEffect
                }
                view.setRenderEffect(combined)
            }
            if (videoW > 0 && videoH > 0) {
                applyCenterCropTransform(view, view.width, view.height, videoW, videoH)
            }
        },
    )
}

private fun parseHexColor(hex: String, fallback: Color): Color {
    val clean = hex.trim().removePrefix("#")
    if (clean.length != 6) return fallback
    return runCatching { Color(("FF$clean").toLong(16).toInt()) }.getOrDefault(fallback)
}

fun buildCustomPalette(
    bgMainHex: String,
    bgSubtleHex: String,
    accentHex: String,
    textMainHex: String,
    bgNavHex: String = bgMainHex,
    id: String = "custom",
    name: String = "Custom Theme",
): MLockerPalette {
    val base = MLOCKER_PALETTES.first()
    val bgMain = parseHexColor(bgMainHex, base.bgMain)
    val bgNav = parseHexColor(bgNavHex, bgMain)
    val bgSubtle = parseHexColor(bgSubtleHex, base.bgSubtle)
    val accent = parseHexColor(accentHex, base.accent)
    val textMain = parseHexColor(textMainHex, base.textMain)
    val isLight = AppearanceLogic.relativeLuminanceHex(bgMainHex) > 0.45
    val shiftTarget = if (isLight) Color.Black else Color.White
    val bgElevated = lerp(bgSubtle, shiftTarget, 0.08f)
    val bgHover = lerp(bgSubtle, shiftTarget, 0.14f)
    val bgInput = lerp(bgMain, if (isLight) Color.White else Color.Black, 0.12f)
    return base.copy(
        id = id,
        name = name,
        tagline = "Custom user-created palette",
        bgMain = bgMain,
        bgNav = bgNav,
        bgSubtle = bgSubtle,
        bgElevated = bgElevated,
        bgHover = bgHover,
        bgInput = bgInput,
        accent = accent,
        accentHover = lerp(accent, Color.White, if (isLight) 0.08f else 0.18f),
        accentMuted = lerp(bgMain, accent, 0.22f),
        textMain = textMain,
        textSecondary = lerp(textMain, bgMain, 0.34f),
        textMuted = lerp(textMain, bgMain, 0.56f),
        borderSubtle = lerp(bgSubtle, textMain, 0.14f),
        borderStrong = lerp(bgSubtle, textMain, 0.28f),
    )
}

@Composable
fun MLockerTheme(
    themeId: String = "midnight-amber",
    customPalette: MLockerPalette? = null,
    appearance: AppearancePrefs = AppearancePrefs(),
    content: @Composable () -> Unit,
) {
    if (MLockerAppearance.active != appearance) {
        MLockerAppearance.active = appearance
    }
    val basePalette = if (themeId.startsWith("custom") && customPalette != null) {
        customPalette
    } else {
        paletteById(themeId)
    }
    val overrideHex = if (MLockerAppearance.isBgActive) {
        AppearanceLogic.resolvePrimaryTextHex(appearance.textColorMode, appearance.customTextHex)
    } else null
    val palette = if (overrideHex != null) {
        val primary = parseHexColor(overrideHex, basePalette.textMain)
        basePalette.copy(
            textMain = primary,
            textSecondary = primary.copy(alpha = 0.86f),
            textMuted = primary.copy(alpha = 0.72f),
        )
    } else {
        basePalette
    }
    if (MLockerColors.activePalette != palette) {
        MLockerColors.activePalette = palette
    }
    val scheme = darkColorScheme(
        primary = palette.accent,
        onPrimary = palette.bgMain,
        secondary = palette.success,
        onSecondary = palette.bgMain,
        background = palette.bgMain,
        onBackground = palette.textMain,
        surface = palette.bgSubtle,
        onSurface = palette.textMain,
        surfaceVariant = palette.bgElevated,
        onSurfaceVariant = palette.textSecondary,
        outline = palette.borderSubtle,
        error = palette.error,
        onError = palette.textMain,
    )
    MaterialTheme(
        colorScheme = scheme,
        content = content,
    )
}

@Composable
fun StatusPill(statusWire: String, modifier: Modifier = Modifier) {
    val status = MediaStatus.fromWire(statusWire)
    val color = when (status) {
        MediaStatus.PLAN_TO_CONSUME -> MLockerColors.StatusPlan
        MediaStatus.IN_PROGRESS -> MLockerColors.StatusProgress
        MediaStatus.COMPLETED -> MLockerColors.StatusCompleted
        MediaStatus.ON_HOLD -> MLockerColors.StatusOnHold
        MediaStatus.DROPPED -> MLockerColors.StatusDropped
    }
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(color.copy(alpha = 0.14f))
            .border(1.dp, color.copy(alpha = 0.34f), RoundedCornerShape(6.dp))
            .padding(horizontal = 7.dp, vertical = 3.dp),
    ) {
        Text(
            text = status.label,
            color = color,
            fontSize = 11.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MediaPoster(
    posterUrl: String?,
    title: String,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(MLockerColors.BgElevated)
            .border(1.dp, MLockerColors.BorderSubtle, RoundedCornerShape(6.dp)),
        contentAlignment = Alignment.Center,
    ) {
        if (!posterUrl.isNullOrBlank()) {
            AsyncImage(
                model = posterUrl,
                contentDescription = title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                modifier = Modifier.padding(10.dp),
            ) {
                Icon(
                    imageVector = Icons.Default.Movie,
                    contentDescription = null,
                    tint = MLockerColors.TextMuted,
                    modifier = Modifier.size(28.dp),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = title,
                    color = MLockerColors.TextMuted,
                    fontSize = 11.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
fun SurfaceCard(
    modifier: Modifier = Modifier,
    elevated: Boolean = false,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val baseContainer = if (elevated) MLockerColors.BgElevated else MLockerColors.BgSubtle
    val baseBorder = if (elevated) MLockerColors.Divider else MLockerColors.BorderSubtle
    val container = MLockerAppearance.cardColor(baseContainer, elevated)
    val border = MLockerAppearance.cardBorder(baseBorder, elevated)
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = modifier,
            shape = RoundedCornerShape(8.dp),
            color = container,
            border = BorderStroke(1.dp, border),
        ) {
            Column(content = content)
        }
    } else {
        Surface(
            modifier = modifier,
            shape = RoundedCornerShape(8.dp),
            color = container,
            border = BorderStroke(1.dp, border),
        ) {
            Column(content = content)
        }
    }
}

fun formatProgressText(item: UserMediaEntity): String {
    return when (MediaType.fromWire(item.mediaType)) {
        MediaType.TV, MediaType.ANIME -> {
            val w = item.watchedEpisodes ?: 0
            val tot = item.totalEpisodes?.let { "/$it" } ?: ""
            "Ep $w$tot"
        }
        MediaType.MANGA, MediaType.NOVEL -> {
            val r = item.readChapters ?: 0
            val tot = item.totalChapters?.let { "/$it" } ?: ""
            "Ch $r$tot"
        }
        MediaType.GAME -> {
            val h = item.hoursPlayed ?: 0.0
            "${String.format(java.util.Locale.US, "%.1f", h)}h played"
        }
        MediaType.MOVIE -> item.year?.toString() ?: "Movie"
    }
}

fun formatDuration(seconds: Int): String {
    val hrs = seconds / 3600
    val mins = (seconds % 3600) / 60
    val secs = seconds % 60
    return when {
        hrs > 0 && mins > 0 -> "${hrs}h ${mins}m"
        hrs > 0 -> "${hrs}h"
        mins > 0 -> "${mins}m"
        else -> "${secs}s"
    }
}

val MonoFamily = FontFamily.Monospace
