package cn.gxa3.poker;

import java.io.IOException;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.channels.SelectionKey;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.java_websocket.WebSocket;
import org.java_websocket.WebSocketAdapter;
import org.java_websocket.WebSocketImpl;
import org.java_websocket.drafts.Draft;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.exceptions.InvalidDataException;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.handshake.ServerHandshakeBuilder;
import org.java_websocket.server.DefaultWebSocketServerFactory;
import org.java_websocket.server.WebSocketServer;

/** One-shot LAN text transport. No Android, Engine.IO or Socket.IO dependencies. */
public final class HotspotServer implements AutoCloseable {
    private static final int MAX_CLIENTS = 16, MAX_BYTES = 65536;
    public interface Listener { void wire(String kind, String id, String ip, String text); }

    public static final class Address {
        public final String ip, iface;
        private final InetAddress local;
        private final int prefix;

        private Address(NetworkInterface network, InterfaceAddress address) {
            local = address.getAddress();
            ip = local.getHostAddress();
            iface = network.getName();
            prefix = address.getNetworkPrefixLength();
        }

        private boolean accepts(InetAddress peer) {
            if (!(peer instanceof Inet4Address) || !peer.isSiteLocalAddress()) return false;
            int difference = ByteBuffer.wrap(local.getAddress()).getInt() ^ ByteBuffer.wrap(peer.getAddress()).getInt();
            return (difference >>> (32 - prefix)) == 0;
        }
    }

    public static List<Address> addresses() throws SocketException {
        List<Address> result = new ArrayList<>();
        // Tethering often has its own interface, absent from the active network.
        Enumeration<NetworkInterface> all = NetworkInterface.getNetworkInterfaces();
        while (all != null && all.hasMoreElements()) {
            NetworkInterface network = all.nextElement();
            if (!network.isUp() || network.isLoopback()) continue;
            for (InterfaceAddress entry : network.getInterfaceAddresses()) {
                InetAddress ip = entry.getAddress();
                int prefix = entry.getNetworkPrefixLength();
                if (ip instanceof Inet4Address && ip.isSiteLocalAddress() && prefix > 0 && prefix <= 32) {
                    result.add(new Address(network, entry));
                }
            }
        }
        return result;
    }

    private static final class Client {
        final String id = UUID.randomUUID().toString();
        final String ip;
        Client(SocketChannel channel) { ip = channel.socket().getInetAddress().getHostAddress(); }
    }

    private final Listener listener;
    private final String ip;
    private final int port;
    private final ConcurrentMap<String, WebSocket> peers = new ConcurrentHashMap<>();
    private final CountDownLatch ready = new CountDownLatch(1);
    private volatile Exception failure;
    private volatile boolean stopped;
    private Endpoint endpoint;
    private RoomDiscovery invitations;

    public void advertise(String code) {
        if (invitations != null) invitations.advertise(code);
    }

    public HotspotServer(String ip, int port, Listener listener) {
        if (port < 1 || port > 65535) throw new IllegalArgumentException("Invalid port");
        this.ip = ip;
        this.port = port;
        this.listener = listener;
    }

    public synchronized void start() throws IOException, InterruptedException {
        if (stopped || endpoint != null) throw new IllegalStateException("Already used");
        for (Address address : addresses()) {
            if (!address.ip.equals(ip)) continue;
            endpoint = new Endpoint(address, port);
            try {
                endpoint.start();
                if (!ready.await(5, TimeUnit.SECONDS)) throw new SocketTimeoutException("Start timed out");
                if (failure != null) throw new IOException("Listen failed: " + failure.getMessage(), failure);
                if (port == RoomDiscovery.PORT) {
                    try { invitations = new RoomDiscovery(address.local, address.prefix); }
                    catch (IOException | SecurityException ignored) { /* QR invitations still work. */ }
                }
                return;
            } catch (IOException | InterruptedException | RuntimeException e) {
                close();
                throw e;
            }
        }
        throw new IllegalArgumentException("Select a local private IPv4 address");
    }

    public void send(String id, String text) {
        WebSocket peer = id == null ? null : peers.get(id);
        if (peer == null || !peer.isOpen()) throw new IllegalStateException("Not connected");
        if (text == null || text.length() > MAX_BYTES || text.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES)
            throw new IllegalArgumentException("Invalid text or message too large");
        peer.send(text);
    }

    public void close(String id) {
        WebSocket peer = id == null ? null : peers.get(id);
        if (peer != null) peer.close(1000);
    }

    @Override public synchronized void close() {
        if (stopped) return;
        stopped = true;
        if (invitations != null) invitations.close();
        if (endpoint == null) return;
        endpoint.timer.shutdownNow();
        for (WebSocket peer : peers.values()) peer.closeConnection(1001, "Stopped");
        endpoint.dropChannels();
        try { endpoint.stop(1500); }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        finally { endpoint.dropChannels(); peers.clear(); }
    }

    private final class Endpoint extends WebSocketServer {
        private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
        private final Map<SocketChannel, Long> channels = new HashMap<>();

        Endpoint(Address address, int port) {
            super(new InetSocketAddress(address.local, port), 1,
                Collections.singletonList(new Draft_6455(Collections.emptyList(), MAX_BYTES)));
            setTcpNoDelay(true);
            setReuseAddr(true);
            // Count TCP sockets before upgrade, including idle/incomplete handshakes.
            setWebSocketFactory(new DefaultWebSocketServerFactory() {
                @Override public SocketChannel wrapChannel(SocketChannel channel, SelectionKey key) {
                    synchronized (channels) {
                        if (channels.size() >= MAX_CLIENTS) expire();
                        if (stopped || !address.accepts(channel.socket().getInetAddress()) || channels.size() >= MAX_CLIENTS) {
                            drop(channel);
                        } else channels.put(channel, System.nanoTime());
                    }
                    return channel;
                }

                @Override public WebSocketImpl createWebSocket(WebSocketAdapter adapter, List<Draft> drafts) {
                    return new WebSocketImpl(adapter, drafts) {
                        private int headerBytes;
                        @Override public void decode(ByteBuffer data) {
                            if (!isOpen() && (headerBytes += data.remaining()) > 16384) {
                                closeConnection(1009, "Header too large");
                                return;
                            }
                            super.decode(data);
                        }
                    };
                }
            });
        }

        private void drop(SocketChannel channel) {
            try { channel.close(); } catch (IOException ignored) { }
        }

        void dropChannels() {
            synchronized (channels) {
                for (SocketChannel channel : channels.keySet()) drop(channel);
                channels.clear();
            }
        }

        private void expire() {
            synchronized (channels) {
                Iterator<Map.Entry<SocketChannel, Long>> it = channels.entrySet().iterator();
                while (it.hasNext()) {
                    Map.Entry<SocketChannel, Long> entry = it.next();
                    if (!entry.getKey().isOpen()) it.remove();
                    else if (entry.getValue() != null && System.nanoTime() - entry.getValue() > TimeUnit.SECONDS.toNanos(5)) {
                        drop(entry.getKey());
                        it.remove();
                    }
                }
            }
        }

        @Override public void onStart() {
            if (!stopped) timer.scheduleWithFixedDelay(this::expire, 1, 1, TimeUnit.SECONDS);
            ready.countDown();
        }

        @Override public ServerHandshakeBuilder onWebsocketHandshakeReceivedAsServer(WebSocket peer, Draft draft,
                ClientHandshake request) throws InvalidDataException {
            String path = request.getResourceDescriptor();
            if (stopped || !path.matches("/socket\\.io/\\?EIO=4&transport=websocket(?:&t=[A-Za-z0-9_.-]{1,64})?") ||
                (request.hasFieldValue("Origin") && !"https://localhost".equals(request.getFieldValue("Origin")))) {
                throw new InvalidDataException(1008, "Forbidden");
            }
            return super.onWebsocketHandshakeReceivedAsServer(peer, draft, request);
        }

        @Override public void onOpen(WebSocket peer, ClientHandshake request) {
            SocketChannel channel = (SocketChannel) ((WebSocketImpl) peer).getChannel();
            synchronized (channels) {
                if (stopped || !channels.containsKey(channel)) { peer.close(1001); return; }
                channels.put(channel, null);
            }
            Client client = new Client(channel);
            peer.setAttachment(client);
            peers.put(client.id, peer);
            event(peer, "open", "");
        }

        private void event(WebSocket peer, String kind, String text) {
            Client client = peer.getAttachment();
            if (client != null) listener.wire(kind, client.id, client.ip, text);
        }

        @Override public void onMessage(WebSocket peer, String text) {
            if (text.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) peer.close(1009);
            else event(peer, "message", text);
        }
        @Override public void onMessage(WebSocket peer, ByteBuffer data) { peer.close(1003); }
        @Override public void onClose(WebSocket peer, int code, String reason, boolean remote) {
            synchronized (channels) { channels.remove(((WebSocketImpl) peer).getChannel()); }
            Client client = peer.getAttachment();
            if (client != null && peers.remove(client.id) != null) event(peer, "close", reason);
        }
        @Override public void onError(WebSocket peer, Exception error) {
            if (peer != null) event(peer, "error", error.toString());
            else if (!stopped) {
                failure = error;
                if (ready.getCount() == 0) listener.wire("error", "", ip, error.toString());
                ready.countDown();
            }
        }
    }
}
