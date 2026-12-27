package com.medialocker.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.medialocker.app.core.domain.LocalProfileLogic
import com.medialocker.app.ui.theme.MLockerBookmarkLogo
import com.medialocker.app.ui.theme.MLockerColors
import com.medialocker.app.ui.theme.MonoFamily
import com.medialocker.app.ui.theme.SurfaceCard

/**
 * First-run mode chooser letting new Android users set up MLocker either as
 * a standalone main app (local profile + optional PBKDF2 PIN lock, zero laptop
 * required) or as a Desktop Companion synced via QR / LAN / folder.
 */
@Composable
fun FirstRunModeSetupDialog(
    onChooseStandalone: (displayName: String, username: String, pin: String?) -> Unit,
    onChooseCompanion: () -> Unit,
) {
    var step by remember { mutableIntStateOf(0) } // 0 = pick mode, 1 = create local profile
    var displayName by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var errorText by remember { mutableStateOf<String?>(null) }

    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(dismissOnBackPress = false, dismissOnClickOutside = false),
    ) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = MLockerColors.BgElevated,
            border = BorderStroke(1.dp, MLockerColors.BorderSubtle),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier
                    .padding(20.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    MLockerBookmarkLogo(modifier = Modifier.size(28.dp))
                    Column {
                        Text(
                            "WELCOME TO MLOCKER",
                            color = MLockerColors.Accent,
                            fontFamily = MonoFamily,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            if (step == 0) "Choose how to use MLocker" else "Create Your Local Profile",
                            color = MLockerColors.TextMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }

                if (step == 0) {
                    Text(
                        "You can switch modes anytime in Settings without losing your library.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 12.sp,
                    )

                    SurfaceCard(
                        onClick = { step = 1 },
                        elevated = true,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(Icons.Default.PhoneAndroid, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(26.dp))
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("Use Standalone on Phone", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                Text(
                                    "No laptop needed. Create a local profile, track all 6 categories offline, optional PIN lock, and export .zip backups anytime.",
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                    }

                    SurfaceCard(
                        onClick = onChooseCompanion,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Icon(Icons.Default.QrCodeScanner, contentDescription = null, tint = MLockerColors.StatusCompleted, modifier = Modifier.size(26.dp))
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("Connect as Desktop Companion", color = MLockerColors.TextMain, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                Text(
                                    "Pair with MLocker Desktop over Wi-Fi QR code or encrypted Syncthing folder for live SyncProtocol v2 sync.",
                                    color = MLockerColors.TextSecondary,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                    }
                } else {
                    Text(
                        "Stored 100% locally on this phone — no cloud account or server required. Optional PIN uses salted PBKDF2 hashing.",
                        color = MLockerColors.TextSecondary,
                        fontSize = 11.sp,
                    )
                    OutlinedTextField(
                        value = displayName,
                        onValueChange = {
                            displayName = it
                            errorText = null
                        },
                        label = { Text("Display Name") },
                        placeholder = { Text("e.g. Aryan") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = username,
                        onValueChange = { username = it },
                        label = { Text("@username (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = pin,
                        onValueChange = {
                            if (it.length <= 8 && it.all { ch -> ch.isDigit() }) {
                                pin = it
                                errorText = null
                            }
                        },
                        label = { Text("App Lock PIN (optional, 4–8 digits)") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    errorText?.let {
                        Text(it, color = MLockerColors.StatusDropped, fontSize = 11.sp)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedButton(
                            onClick = { step = 0 },
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Back", color = MLockerColors.TextSecondary)
                        }
                        Button(
                            onClick = {
                                val cleanName = LocalProfileLogic.sanitizeDisplayName(displayName)
                                if (cleanName.isEmpty()) {
                                    errorText = "Enter a display name to continue."
                                    return@Button
                                }
                                if (pin.isNotEmpty() && !LocalProfileLogic.isValidPin(pin)) {
                                    errorText = "PIN must be 4 to 8 digits, or leave empty."
                                    return@Button
                                }
                                onChooseStandalone(
                                    cleanName,
                                    LocalProfileLogic.sanitizeUsername(username),
                                    pin.takeIf { it.isNotEmpty() },
                                )
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Start", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun LocalPinLockScreen(
    displayName: String,
    onVerify: (String) -> Boolean,
    onUnlocked: () -> Unit,
) {
    var pin by remember { mutableStateOf("") }
    var wrong by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MLockerColors.BgMain)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        SurfaceCard(elevated = true, modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.padding(22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(Icons.Default.Lock, contentDescription = null, tint = MLockerColors.Accent, modifier = Modifier.size(32.dp))
                Text("MLocker Locked", color = MLockerColors.TextMain, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                Text(
                    if (displayName.isNotBlank()) "Enter PIN for $displayName" else "Enter your local App Lock PIN",
                    color = MLockerColors.TextSecondary,
                    fontSize = 12.sp,
                )
                OutlinedTextField(
                    value = pin,
                    onValueChange = {
                        if (it.length <= 8 && it.all { ch -> ch.isDigit() }) {
                            pin = it
                            wrong = false
                        }
                    },
                    label = { Text("PIN") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    isError = wrong,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (wrong) {
                    Text("Incorrect PIN. Try again.", color = MLockerColors.StatusDropped, fontSize = 12.sp)
                }
                Button(
                    enabled = pin.length >= 4,
                    onClick = {
                        if (onVerify(pin)) {
                            onUnlocked()
                        } else {
                            wrong = true
                            pin = ""
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MLockerColors.Accent),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Unlock", color = MLockerColors.AccentContrast, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
