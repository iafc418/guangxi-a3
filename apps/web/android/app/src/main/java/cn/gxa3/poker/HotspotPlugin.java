package cn.gxa3.poker;

import android.view.Window;
import android.view.WindowManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.Map;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "Hotspot")
public final class HotspotPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private HotspotServer server;
    private boolean addedScreenFlag;

    private interface Action { JSObject run() throws Exception; }

    private void submit(PluginCall call, Action action) {
        worker.execute(() -> {
            try { call.resolve(action.run()); }
            catch (Exception e) { call.reject(e.toString(), e); }
        });
    }

    @PluginMethod public void addresses(PluginCall call) {
        submit(call, () -> {
            JSArray list = new JSArray();
            for (HotspotServer.Address a : HotspotServer.addresses()) {
                JSObject item = new JSObject();
                item.put("ip", a.ip);
                item.put("iface", a.iface);
                list.put(item);
            }
            JSObject result = new JSObject();
            result.put("addresses", list);
            return result;
        });
    }

    @PluginMethod public void advertise(PluginCall call) {
        submit(call, () -> {
            if (server != null) server.advertise(call.getString("code", ""));
            return new JSObject();
        });
    }

    @PluginMethod public void discover(PluginCall call) {
        submit(call, () -> {
            JSArray rooms = new JSArray();
            JSObject result = new JSObject();
            result.put("rooms", rooms);
            if (server != null || !BuildConfig.DEBUG) return result;
            ConnectivityManager cm = getContext().getSystemService(ConnectivityManager.class);
            // A hotspot without Internet may not be the system default network.
            for (Network network : cm.getAllNetworks()) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(network);
                if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                        || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
                LinkProperties links = cm.getLinkProperties(network);
                if (links == null) continue;
                InetAddress gateway = null;
                for (RouteInfo route : links.getRoutes()) {
                    if (route.isDefaultRoute() && route.getGateway() instanceof Inet4Address) gateway = route.getGateway();
                }
                for (LinkAddress addr : links.getLinkAddresses()) {
                    InetAddress local = addr.getAddress();
                    if (!(local instanceof Inet4Address) || !local.isSiteLocalAddress()) continue;
                    try (DatagramSocket socket = new DatagramSocket(null)) {
                        network.bindSocket(socket);
                        socket.bind(new InetSocketAddress(local, 0));
                        for (Map.Entry<String,String> room : RoomDiscovery.find(socket, local, addr.getPrefixLength(), gateway).entrySet()) {
                            JSObject item = new JSObject();
                            item.put("ip", room.getKey());
                            item.put("code", room.getValue());
                            rooms.put(item);
                        }
                    }
                    return result;
                }
            }
            return result;
        });
    }

    private void screen(boolean on) {
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            int flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
            if (on && (window.getAttributes().flags & flag) == 0) {
                window.addFlags(flag);
                addedScreenFlag = true;
            } else if (!on && addedScreenFlag) {
                window.clearFlags(flag);
                addedScreenFlag = false;
            }
        });
    }

    private void wire(String kind, String id, String ip, String text) {
        JSObject data = new JSObject();
        data.put("kind", kind);
        data.put("id", id);
        data.put("ip", ip);
        data.put("text", text);
        notifyListeners("wire", data);
    }

    @PluginMethod public void start(PluginCall call) {
        submit(call, () -> {
            if (server != null) throw new IllegalStateException("Already hosting");
            HotspotServer next = new HotspotServer(call.getString("ip"), call.getInt("port", 0), this::wire);
            next.start();
            server = next;
            screen(true);
            return new JSObject();
        });
    }

    @PluginMethod public void send(PluginCall call) {
        submit(call, () -> {
            if (server == null) throw new IllegalStateException("Not hosting");
            server.send(call.getString("id"), call.getString("text"));
            return new JSObject();
        });
    }

    @PluginMethod public void close(PluginCall call) {
        submit(call, () -> {
            if (server != null) server.close(call.getString("id"));
            return new JSObject();
        });
    }

    private void shutdown() {
        if (server == null) return;
        try { server.close(); }
        finally { server = null; screen(false); }
    }

    @PluginMethod public void stop(PluginCall call) {
        submit(call, () -> { shutdown(); return new JSObject(); });
    }

    @Override protected void handleOnDestroy() {
        worker.execute(this::shutdown);
        worker.shutdown();
        super.handleOnDestroy();
    }
}
