import cn.gxa3.poker.HotspotServer;
import java.net.*;
import java.net.http.*;
import java.util.*;
import java.util.concurrent.*;

/** Standalone JDK 17 smoke test; run with HotspotServer, Java-WebSocket and slf4j-api on classpath. */
public final class HotspotSmoke {
    static final HttpClient client = HttpClient.newHttpClient();
    static final String path = "/socket.io/?EIO=4&transport=websocket";
    static final BlockingQueue<String> replies = new LinkedBlockingQueue<>();
    static WebSocket connect(String url, String origin) throws Exception {
        WebSocket.Builder builder = client.newWebSocketBuilder();
        if (origin != null) builder.header("Origin", origin);
        return builder.buildAsync(URI.create(url), new WebSocket.Listener() {
            public CompletionStage<?> onText(WebSocket ws, CharSequence text, boolean last) {
                replies.add(text.toString());
                ws.request(1);
                return null;
            }
            public CompletionStage<?> onClose(WebSocket ws, int code, String reason) {
                replies.add("closed:" + code);
                return null;
            }
        }).get(4, TimeUnit.SECONDS);
    }
    static void deny(String url, String origin) throws Exception {
        try { connect(url, origin); throw new AssertionError("Accepted " + url + " " + origin); }
        catch (ExecutionException expected) { }
    }
    static void expect(BlockingQueue<String> queue, String expected) throws Exception {
        String got = queue.poll(4, TimeUnit.SECONDS);
        if (!expected.equals(got)) throw new AssertionError("Expected " + expected + ", got " + got);
    }
    public static void main(String[] args) throws Exception {
        String ip = args.length == 0 ? HotspotServer.addresses().get(0).ip : args[0];
        int port;
        try (ServerSocket ss = new ServerSocket(0, 1, InetAddress.getByName(ip))) { port = ss.getLocalPort(); }
        String base = "ws://" + ip + ":" + port;
        BlockingQueue<String> events = new LinkedBlockingQueue<>();
        BlockingQueue<String> ids = new LinkedBlockingQueue<>();
        HotspotServer.Listener listener = (kind, id, remote, text) -> {
            if (kind.equals("open")) ids.add(id);
            events.add(kind + ":" + remote + ":" + text);
        };
        try (HotspotServer invalid = new HotspotServer("0.0.0.0", port, listener)) {
            try { invalid.start(); throw new AssertionError("wildcard accepted"); }
            catch (IllegalArgumentException expected) { }
        }
        try (HotspotServer server = new HotspotServer(ip, port, listener)) {
            server.start();
            try (HotspotServer busy = new HotspotServer(ip, port, listener)) {
                try { busy.start(); throw new AssertionError("busy port accepted"); }
                catch (java.io.IOException expected) { }
            }
            deny(base + path, "https://example.org");
            deny(base + path, "null");
            deny(base + "/wrong", null);
            WebSocket ws = connect(base + path + "&t=abc-12", "https://localhost");
            expect(events, "open:" + ip + ":");
            String id = ids.remove();
            String payload = "42[\"test\",\"广西\"]";
            ws.sendText(payload, true).join();
            expect(events, "message:" + ip + ":" + payload);
            server.send(id, payload);
            expect(replies, payload);
            ws.sendText("x".repeat(65537), true).join();
            expect(replies, "closed:1009");
            List<WebSocket> sockets = new ArrayList<>();
            for (int i = 0; i < 16; i++) sockets.add(connect(base + path, null));
            deny(base + path, null);
            for (WebSocket s : sockets) s.abort();
        }
        try (HotspotServer again = new HotspotServer(ip, port, listener)) { again.start(); }
        System.out.println("PASS: bind, origin, path, text, size, connection cap, restart");
    }
}
