import cn.gxa3.poker.HotspotServer;
import java.io.*;
import java.net.*;
import cn.gxa3.poker.RoomDiscovery;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** JVM equivalent of the native plugin's message bridge, for automated LAN testing. */
public class HotspotHarness {
  public static void main(String[] args) throws Exception {
    try (HotspotServer server = new HotspotServer(args[0], Integer.parseInt(args[1]), (kind,id,ip,text)->{
      String payload = text==null ? "" : Base64.getEncoder().encodeToString(text.getBytes(StandardCharsets.UTF_8));
      System.out.println(kind+" "+id+" "+ip+" "+payload);
    })) {
      server.start();
      System.out.println("ready");
      BufferedReader in = new BufferedReader(new InputStreamReader(System.in));
      for (String line; (line=in.readLine())!=null;) {
        if (line.startsWith("advertise:")) { server.advertise(line.substring(10)); continue; }
        if (line.equals("discover")) {
          InetAddress address = InetAddress.getByName(args[0]);
          try (DatagramSocket client = new DatagramSocket(0, address)) {
            System.out.println("found:" + RoomDiscovery.find(client, address, 32, address).getOrDefault(args[0], ""));
          }
          continue;
        }
        String[] p = line.split(" ",2);
        try {
          if (p.length==1) server.close(p[0]);
          else server.send(p[0],new String(Base64.getDecoder().decode(p[1]),StandardCharsets.UTF_8));
        } catch(IllegalStateException disconnected) { /* socket closed between event and reply */ }
      }
    }
  }
}
