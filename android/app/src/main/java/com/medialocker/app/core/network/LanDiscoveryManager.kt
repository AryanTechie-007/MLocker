package com.medialocker.app.core.network

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.net.Inet4Address

data class DiscoveredLanPeer(
    val hostPort: String,
    val namespaceId: String?,
    val desktopDeviceId: String?,
)

/**
 * Discovers Desktop MLocker instances advertising `_mlocker._tcp.` on local Wi-Fi
 * using Android's native NsdManager (zero extra mDNS dependencies).
 */
class LanDiscoveryManager(context: Context) {
    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val _discovered = MutableStateFlow<List<DiscoveredLanPeer>>(emptyList())
    val discovered: StateFlow<List<DiscoveredLanPeer>> = _discovered.asStateFlow()

    private var discoveryListener: NsdManager.DiscoveryListener? = null

    fun start() {
        val mgr = nsdManager ?: return
        if (discoveryListener != null) return

        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                stop()
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                val name = serviceInfo.serviceName ?: return
                _discovered.value = _discovered.value.filterNot { it.desktopDeviceId != null && name.contains(it.desktopDeviceId) }
            }

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!serviceInfo.serviceType.contains("_mlocker._tcp")) return
                @Suppress("DEPRECATION")
                mgr.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) = Unit
                    override fun onServiceResolved(resolved: NsdServiceInfo) {
                        @Suppress("DEPRECATION")
                        val host = resolved.host ?: return
                        if (host !is Inet4Address) return
                        val ip = host.hostAddress ?: return
                        val port = resolved.port
                        if (port <= 0) return
                        val ns = resolved.attributes["ns"]?.decodeToString()
                        val did = resolved.attributes["did"]?.decodeToString()
                        val peer = DiscoveredLanPeer("$ip:$port", ns, did)
                        _discovered.value = (_discovered.value.filterNot { it.hostPort == peer.hostPort } + peer)
                    }
                })
            }
        }

        discoveryListener = listener
        runCatching {
            mgr.discoverServices("_mlocker._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        }.onFailure {
            discoveryListener = null
        }
    }

    fun stop() {
        val mgr = nsdManager ?: return
        val listener = discoveryListener ?: return
        discoveryListener = null
        runCatching { mgr.stopServiceDiscovery(listener) }
    }
}
