package cn.gxa3.poker;

import java.io.IOException;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/** Local invitation discovery. The reply never provides a URL or a destination port. */
public final class RoomDiscovery implements AutoCloseable {
    public static final int PORT = 8787; // UDP, alongside the WebSocket TCP listener
    private final DatagramSocket socket;
    private final InetAddress local;
    private final int prefix;
    private volatile String code = "";

    public RoomDiscovery(InetAddress local, int prefix) throws IOException {
        this.local = local;
        this.prefix = prefix;
        socket = new DatagramSocket(PORT, InetAddress.getByName("0.0.0.0"));
        Thread responder = new Thread(this::respond, "gx-room-invitations");
        responder.setDaemon(true);
        responder.start();
    }

    public void advertise(String value) {
        code = value != null && value.matches("[0-9]{4}") ? value : "";
    }

    private static boolean nearby(InetAddress local, int prefix, InetAddress peer) {
        if (!(peer instanceof Inet4Address) || !peer.isSiteLocalAddress() || prefix < 1 || prefix > 32) return false;
        int difference = ByteBuffer.wrap(local.getAddress()).getInt() ^ ByteBuffer.wrap(peer.getAddress()).getInt();
        return (difference >>> (32 - prefix)) == 0;
    }

    private static void send(DatagramSocket socket, String message, InetAddress target, int port) throws IOException {
        byte[] bytes = message.getBytes(StandardCharsets.US_ASCII);
        socket.send(new DatagramPacket(bytes, bytes.length, target, port));
    }

    private void respond() {
        byte[] buffer = new byte[80];
        while (!socket.isClosed()) {
            try {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                socket.receive(packet);
                String current = code;
                if (current.isEmpty() || !nearby(local, prefix, packet.getAddress())) continue;
                String query = new String(buffer, 0, packet.getLength(), StandardCharsets.US_ASCII);
                if (!query.matches("GXYS1[?][a-f0-9]{16}")) continue;
                send(socket, "GXYS1!" + query.substring(6) + ":" + current, packet.getAddress(), packet.getPort());
            } catch (SocketException closed) { break; }
            catch (IOException ignored) { /* A guest can leave Wi-Fi while we reply. */ }
        }
    }

    /** The caller owns the socket and can bind it to Android's Wi-Fi network first. */
    public static Map<String,String> find(DatagramSocket client, InetAddress local, int prefix,
                                          InetAddress gateway) throws IOException {
        Map<String,String> rooms = new LinkedHashMap<>();
        if (!(local instanceof Inet4Address) || !local.isSiteLocalAddress() || prefix < 1 || prefix > 32) return rooms;
        String nonce = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        String query = "GXYS1?" + nonce;
        // Prefer the actual hotspot gateway. A directed broadcast also reaches a friend hosting on Wi-Fi.
        if (nearby(local, prefix, gateway)) {
            try { send(client, query, gateway, PORT); } catch (IOException ignored) {}
        }
        if (prefix < 31) {
            int broadcast = ByteBuffer.wrap(local.getAddress()).getInt() | (-1 >>> prefix);
            try {
                client.setBroadcast(true);
                send(client, query, InetAddress.getByAddress(ByteBuffer.allocate(4).putInt(broadcast).array()), PORT);
            } catch (IOException ignored) {}
        }
        long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(550);
        byte[] buffer = new byte[80];
        while (rooms.size() < 12) {
            long left = end - System.nanoTime();
            if (left <= 0) break;
            client.setSoTimeout((int) TimeUnit.NANOSECONDS.toMillis(left) + 1);
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try { client.receive(packet); } catch (SocketTimeoutException done) { break; }
            if (packet.getPort() != PORT || !nearby(local, prefix, packet.getAddress())) continue;
            String data = new String(buffer, 0, packet.getLength(), StandardCharsets.US_ASCII);
            if (data.startsWith("GXYS1!" + nonce + ":") && data.substring(23).matches("[0-9]{4}")) {
                rooms.put(packet.getAddress().getHostAddress(), data.substring(23));
            }
        }
        return rooms;
    }

    @Override public void close() { socket.close(); }
}
