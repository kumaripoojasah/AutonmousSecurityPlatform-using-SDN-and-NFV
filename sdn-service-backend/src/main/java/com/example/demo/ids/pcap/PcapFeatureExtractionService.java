package com.example.demo.ids.pcap;

import org.pcap4j.core.PcapHandle;
import org.pcap4j.core.Pcaps;
import org.pcap4j.packet.Packet;
import org.springframework.stereotype.Service;

import java.io.FileWriter;
import java.io.PrintWriter;
import java.nio.file.Path;
import java.util.*;

@Service
public class PcapFeatureExtractionService {

    public void convertPcapToCsv(Path pcapFilePath, Path outputCsvPath) throws Exception {
        PcapHandle handle = Pcaps.openOffline(pcapFilePath.toString());

        int totalPackets = 0;
        int parsedIpPackets = 0;
        int writtenWindows = 0;

        try (PrintWriter writer = new PrintWriter(new FileWriter(outputCsvPath.toFile()))) {
            writer.println("window_start_ms,packetsPerSec,bytesPerSec,meanPktLen,tcpCount,udpCount,icmpCount,uniqueSrcIpCount,uniqueDstIpCount,uniqueDstPortCount,topSrcShare,newFlowsPerSec");

            long currentWindowStartMs = -1;

            long packetCount = 0;
            long byteCount = 0;
            long tcpCount = 0;
            long udpCount = 0;
            long icmpCount = 0;
            Set<String> uniqueSrcIps = new HashSet<>();
            Set<String> uniqueDstIps = new HashSet<>();
            Set<Integer> uniqueDstPorts = new HashSet<>();
            Map<String, Long> srcIpCounts = new HashMap<>();
            Set<String> activeFlows = new HashSet<>();

            Packet packet;
            while ((packet = handle.getNextPacket()) != null) {
                totalPackets++;

                long packetTimeMs = handle.getTimestamp().getTime();
                long windowStartMs = (packetTimeMs / 1000) * 1000;

                byte[] data = packet.getRawData();
                if (data == null || data.length < 14) {
                    continue;
                }

                // Locate IPv4 Header offset across Ethernet (14 bytes), SLL (16 bytes), or SLL2 (20 bytes)
                int ipOffset = -1;
                for (int i = 0; i <= Math.min(data.length - 20, 32); i++) {
                    // IPv4 Version 4 (0x45 or 0x4X) check and total length consistency check
                    if ((data[i] & 0xF0) == 0x40) {
                        int ipHeaderLen = (data[i] & 0x0F) * 4;
                        if (ipHeaderLen >= 20 && (i + ipHeaderLen) <= data.length) {
                            int totalIpLen = ((data[i + 2] & 0xFF) << 8) | (data[i + 3] & 0xFF);
                            if (totalIpLen > 0 && (i + totalIpLen) <= data.length + 4) {
                                ipOffset = i;
                                break;
                            }
                        }
                    }
                }

                if (ipOffset == -1) {
                    continue; // No IPv4 payload found
                }

                parsedIpPackets++;

                if (currentWindowStartMs != -1 && windowStartMs > currentWindowStartMs) {
                    writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
                            uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
                    writtenWindows++;

                    packetCount = 0;
                    byteCount = 0;
                    tcpCount = 0;
                    udpCount = 0;
                    icmpCount = 0;
                    uniqueSrcIps.clear();
                    uniqueDstIps.clear();
                    uniqueDstPorts.clear();
                    srcIpCounts.clear();
                    activeFlows.clear();
                }

                currentWindowStartMs = windowStartMs;

                int length = data.length;
                packetCount++;
                byteCount += length;

                // Extract IPv4 Source and Destination IPs directly from raw bytes
                String srcIp = String.format("%d.%d.%d.%d",
                        data[ipOffset + 12] & 0xFF, data[ipOffset + 13] & 0xFF,
                        data[ipOffset + 14] & 0xFF, data[ipOffset + 15] & 0xFF);

                String dstIp = String.format("%d.%d.%d.%d",
                        data[ipOffset + 16] & 0xFF, data[ipOffset + 17] & 0xFF,
                        data[ipOffset + 18] & 0xFF, data[ipOffset + 19] & 0xFF);

                uniqueSrcIps.add(srcIp);
                uniqueDstIps.add(dstIp);
                srcIpCounts.put(srcIp, srcIpCounts.getOrDefault(srcIp, 0L) + 1);

                // Protocol Field (Offset 9 in IPv4 Header)
                int protocol = data[ipOffset + 9] & 0xFF;
                int ipHeaderLen = (data[ipOffset] & 0x0F) * 4;
                int l4Offset = ipOffset + ipHeaderLen;

                if (protocol == 6 && l4Offset + 4 <= data.length) { // TCP
                    tcpCount++;
                    int dstPort = ((data[l4Offset + 2] & 0xFF) << 8) | (data[l4Offset + 3] & 0xFF);
                    uniqueDstPorts.add(dstPort);
                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":TCP");
                } else if (protocol == 17 && l4Offset + 4 <= data.length) { // UDP
                    udpCount++;
                    int dstPort = ((data[l4Offset + 2] & 0xFF) << 8) | (data[l4Offset + 3] & 0xFF);
                    uniqueDstPorts.add(dstPort);
                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":UDP");
                } else if (protocol == 1) { // ICMP
                    icmpCount++;
                }
            }

            if (currentWindowStartMs != -1 && packetCount > 0) {
                writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
                        uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
                writtenWindows++;
            }

            System.out.println("=== PCAP Extraction Complete ===");
            System.out.println("Total Packets Scanned : " + totalPackets);
            System.out.println("Parsed IPv4 Packets   : " + parsedIpPackets);
            System.out.println("Total Windows Written : " + writtenWindows);

        } finally {
            handle.close();
        }
    }

    private void writeWindowToCsv(PrintWriter writer, long windowStartMs, long packetCount, long byteCount,
                                  long tcpCount, long udpCount, long icmpCount,
                                  Set<String> uniqueSrcIps, Set<String> uniqueDstIps, Set<Integer> uniqueDstPorts,
                                  Map<String, Long> srcIpCounts, Set<String> activeFlows) {

        double packetsPerSec = packetCount;
        double bytesPerSec = byteCount;
        double meanPktLen = packetCount > 0 ? (double) byteCount / packetCount : 0.0;

        long maxSrcCount = srcIpCounts.values().stream().mapToLong(Long::longValue).max().orElse(0L);
        double topSrcShare = packetCount > 0 ? (double) maxSrcCount / packetCount : 0.0;
        double newFlowsPerSec = activeFlows.size();

        writer.printf(Locale.US, "%d,%.2f,%.2f,%.2f,%d,%d,%d,%d,%d,%d,%.4f,%.2f%n",
                windowStartMs, packetsPerSec, bytesPerSec, meanPktLen,
                tcpCount, udpCount, icmpCount,
                uniqueSrcIps.size(), uniqueDstIps.size(), uniqueDstPorts.size(),
                topSrcShare, newFlowsPerSec);
    }
}


//package com.example.demo.ids.pcap;
//
//import org.pcap4j.core.PcapHandle;
//import org.pcap4j.core.Pcaps;
//import org.pcap4j.packet.Packet;
//import org.pcap4j.packet.IpV4Packet;
//import org.pcap4j.packet.TcpPacket;
//import org.pcap4j.packet.UdpPacket;
//import org.pcap4j.packet.IcmpV4CommonPacket;
//import org.springframework.stereotype.Service;
//
//import java.io.FileWriter;
//import java.io.PrintWriter;
//import java.nio.file.Path;
//import java.util.*;
//
//@Service
//public class PcapFeatureExtractionService {
//
//    public void convertPcapToCsv(Path pcapFilePath, Path outputCsvPath) throws Exception {
//        PcapHandle handle = Pcaps.openOffline(pcapFilePath.toString());
//
//        int totalPackets = 0;
//        int parsedIpPackets = 0;
//        int writtenWindows = 0;
//
//        try (PrintWriter writer = new PrintWriter(new FileWriter(outputCsvPath.toFile()))) {
//            writer.println("window_start_ms,packetsPerSec,bytesPerSec,meanPktLen,tcpCount,udpCount,icmpCount,uniqueSrcIpCount,uniqueDstIpCount,uniqueDstPortCount,topSrcShare,newFlowsPerSec");
//
//            long currentWindowStartMs = -1;
//
//            long packetCount = 0;
//            long byteCount = 0;
//            long tcpCount = 0;
//            long udpCount = 0;
//            long icmpCount = 0;
//            Set<String> uniqueSrcIps = new HashSet<>();
//            Set<String> uniqueDstIps = new HashSet<>();
//            Set<Integer> uniqueDstPorts = new HashSet<>();
//            Map<String, Long> srcIpCounts = new HashMap<>();
//            Set<String> activeFlows = new HashSet<>();
//
//            Packet packet;
//            while ((packet = handle.getNextPacket()) != null) {
//                totalPackets++;
//
//                long packetTimeMs = handle.getTimestamp().getTime();
//                long windowStartMs = (packetTimeMs / 1000) * 1000;
//
//                // Robust packet unwrapping for Linux Cooked Capture (SLL)
//                IpV4Packet ip = null;
//                if (packet.contains(IpV4Packet.class)) {
//                    ip = packet.get(IpV4Packet.class);
//                } else if (packet.getPayload() != null) {
//                    Packet p = packet.getPayload();
//                    while (p != null) {
//                        if (p instanceof IpV4Packet) {
//                            ip = (IpV4Packet) p;
//                            break;
//                        }
//                        p = p.getPayload();
//                    }
//                }
//
//                if (ip == null) {
//                    continue;
//                }
//
//                parsedIpPackets++;
//
//                if (currentWindowStartMs != -1 && windowStartMs > currentWindowStartMs) {
//                    writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
//                            uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
//                    writtenWindows++;
//
//                    packetCount = 0;
//                    byteCount = 0;
//                    tcpCount = 0;
//                    udpCount = 0;
//                    icmpCount = 0;
//                    uniqueSrcIps.clear();
//                    uniqueDstIps.clear();
//                    uniqueDstPorts.clear();
//                    srcIpCounts.clear();
//                    activeFlows.clear();
//                }
//
//                currentWindowStartMs = windowStartMs;
//
//                int length = packet.length();
//                packetCount++;
//                byteCount += length;
//
//                String srcIp = ip.getHeader().getSrcAddr().getHostAddress();
//                String dstIp = ip.getHeader().getDstAddr().getHostAddress();
//
//                uniqueSrcIps.add(srcIp);
//                uniqueDstIps.add(dstIp);
//                srcIpCounts.put(srcIp, srcIpCounts.getOrDefault(srcIp, 0L) + 1);
//
//                if (packet.contains(TcpPacket.class)) {
//                    tcpCount++;
//                    TcpPacket tcp = packet.get(TcpPacket.class);
//                    int dstPort = tcp.getHeader().getDstPort().valueAsInt();
//                    uniqueDstPorts.add(dstPort);
//                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":TCP");
//                } else if (packet.contains(UdpPacket.class)) {
//                    udpCount++;
//                    UdpPacket udp = packet.get(UdpPacket.class);
//                    int dstPort = udp.getHeader().getDstPort().valueAsInt();
//                    uniqueDstPorts.add(dstPort);
//                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":UDP");
//                } else if (packet.contains(IcmpV4CommonPacket.class)) {
//                    icmpCount++;
//                }
//            }
//
//            if (currentWindowStartMs != -1 && packetCount > 0) {
//                writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
//                        uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
//                writtenWindows++;
//            }
//
//            System.out.println("=== PCAP Extraction Complete ===");
//            System.out.println("Total Packets Scanned : " + totalPackets);
//            System.out.println("Parsed IPv4 Packets   : " + parsedIpPackets);
//            System.out.println("Total Windows Written : " + writtenWindows);
//
//        } finally {
//            handle.close();
//        }
//    }
//
//    private void writeWindowToCsv(PrintWriter writer, long windowStartMs, long packetCount, long byteCount,
//                                  long tcpCount, long udpCount, long icmpCount,
//                                  Set<String> uniqueSrcIps, Set<String> uniqueDstIps, Set<Integer> uniqueDstPorts,
//                                  Map<String, Long> srcIpCounts, Set<String> activeFlows) {
//
//        double packetsPerSec = packetCount;
//        double bytesPerSec = byteCount;
//        double meanPktLen = packetCount > 0 ? (double) byteCount / packetCount : 0.0;
//
//        long maxSrcCount = srcIpCounts.values().stream().mapToLong(Long::longValue).max().orElse(0L);
//        double topSrcShare = packetCount > 0 ? (double) maxSrcCount / packetCount : 0.0;
//        double newFlowsPerSec = activeFlows.size();
//
//        writer.printf(Locale.US, "%d,%.2f,%.2f,%.2f,%d,%d,%d,%d,%d,%d,%.4f,%.2f%n",
//                windowStartMs, packetsPerSec, bytesPerSec, meanPktLen,
//                tcpCount, udpCount, icmpCount,
//                uniqueSrcIps.size(), uniqueDstIps.size(), uniqueDstPorts.size(),
//                topSrcShare, newFlowsPerSec);
//    }
//}
//
//
//
//
//
//
////package com.example.demo.ids.pcap;
////
////import org.pcap4j.core.PcapHandle;
////import org.pcap4j.core.Pcaps;
////import org.pcap4j.packet.Packet;
////import org.pcap4j.packet.IpV4Packet;
////import org.pcap4j.packet.TcpPacket;
////import org.pcap4j.packet.UdpPacket;
////import org.pcap4j.packet.IcmpV4CommonPacket;
////import org.springframework.stereotype.Service;
////
////import java.io.FileWriter;
////import java.io.PrintWriter;
////import java.nio.file.Path;
////import java.util.*;
////
////@Service
////public class PcapFeatureExtractionService {
////
////    public void convertPcapToCsv(Path pcapFilePath, Path outputCsvPath) throws Exception {
////        PcapHandle handle = Pcaps.openOffline(pcapFilePath.toString());
////
////        int totalPackets = 0;
////        int parsedIpPackets = 0;
////        int writtenWindows = 0;
////
////        try (PrintWriter writer = new PrintWriter(new FileWriter(outputCsvPath.toFile()))) {
////            // Write CSV Header
////            writer.println("window_start_ms,packetsPerSec,bytesPerSec,meanPktLen,tcpCount,udpCount,icmpCount,uniqueSrcIpCount,uniqueDstIpCount,uniqueDstPortCount,topSrcShare,newFlowsPerSec");
////
////            long currentWindowStartMs = -1;
////
////            // Per-window tracking variables
////            long packetCount = 0;
////            long byteCount = 0;
////            long tcpCount = 0;
////            long udpCount = 0;
////            long icmpCount = 0;
////            Set<String> uniqueSrcIps = new HashSet<>();
////            Set<String> uniqueDstIps = new HashSet<>();
////            Set<Integer> uniqueDstPorts = new HashSet<>();
////            Map<String, Long> srcIpCounts = new HashMap<>();
////            Set<String> activeFlows = new HashSet<>();
////
////            Packet packet;
////            while ((packet = handle.getNextPacket()) != null) {
////                totalPackets++;
////
////                // Get packet timestamp in milliseconds
////                long packetTimeMs = handle.getTimestamp().getTime();
////                long windowStartMs = (packetTimeMs / 1000) * 1000;
////
////                // Handle layer-2 encapsulation or payload unwrapping
////                IpV4Packet ip = null;
////                if (packet.contains(IpV4Packet.class)) {
////                    ip = packet.get(IpV4Packet.class);
////                } else if (packet.getPayload() != null && packet.getPayload().contains(IpV4Packet.class)) {
////                    ip = packet.getPayload().get(IpV4Packet.class);
////                }
////
////                if (ip == null) {
////                    continue; // Skip non-IPv4 frames
////                }
////
////                parsedIpPackets++;
////
////                // If timestamp moves to a new 1-second window, flush previous window stats
////                if (currentWindowStartMs != -1 && windowStartMs > currentWindowStartMs) {
////                    writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
////                            uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
////                    writtenWindows++;
////
////                    // Reset counters for the new window
////                    packetCount = 0;
////                    byteCount = 0;
////                    tcpCount = 0;
////                    udpCount = 0;
////                    icmpCount = 0;
////                    uniqueSrcIps.clear();
////                    uniqueDstIps.clear();
////                    uniqueDstPorts.clear();
////                    srcIpCounts.clear();
////                    activeFlows.clear();
////                }
////
////                currentWindowStartMs = windowStartMs;
////
////                // Extract packet features
////                int length = packet.length();
////                packetCount++;
////                byteCount += length;
////
////                String srcIp = ip.getHeader().getSrcAddr().getHostAddress();
////                String dstIp = ip.getHeader().getDstAddr().getHostAddress();
////
////                uniqueSrcIps.add(srcIp);
////                uniqueDstIps.add(dstIp);
////                srcIpCounts.put(srcIp, srcIpCounts.getOrDefault(srcIp, 0L) + 1);
////
////                if (packet.contains(TcpPacket.class)) {
////                    tcpCount++;
////                    TcpPacket tcp = packet.get(TcpPacket.class);
////                    int dstPort = tcp.getHeader().getDstPort().valueAsInt();
////                    uniqueDstPorts.add(dstPort);
////                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":TCP");
////                } else if (packet.contains(UdpPacket.class)) {
////                    udpCount++;
////                    UdpPacket udp = packet.get(UdpPacket.class);
////                    int dstPort = udp.getHeader().getDstPort().valueAsInt();
////                    uniqueDstPorts.add(dstPort);
////                    activeFlows.add(srcIp + ":" + dstIp + ":" + dstPort + ":UDP");
////                } else if (packet.contains(IcmpV4CommonPacket.class)) {
////                    icmpCount++;
////                }
////            }
////
////            // CRITICAL: Write the final window sitting in memory at EOF
////            if (currentWindowStartMs != -1 && packetCount > 0) {
////                writeWindowToCsv(writer, currentWindowStartMs, packetCount, byteCount, tcpCount, udpCount, icmpCount,
////                        uniqueSrcIps, uniqueDstIps, uniqueDstPorts, srcIpCounts, activeFlows);
////                writtenWindows++;
////            }
////
////            System.out.println("=== PCAP Extraction Complete ===");
////            System.out.println("Total Packets Scanned : " + totalPackets);
////            System.out.println("Parsed IPv4 Packets   : " + parsedIpPackets);
////            System.out.println("Total Windows Written : " + writtenWindows);
////
////        } finally {
////            handle.close();
////        }
////    }
////
////    private void writeWindowToCsv(PrintWriter writer, long windowStartMs, long packetCount, long byteCount,
////                                  long tcpCount, long udpCount, long icmpCount,
////                                  Set<String> uniqueSrcIps, Set<String> uniqueDstIps, Set<Integer> uniqueDstPorts,
////                                  Map<String, Long> srcIpCounts, Set<String> activeFlows) {
////
////        double packetsPerSec = packetCount; // 1-second window base
////        double bytesPerSec = byteCount;
////        double meanPktLen = packetCount > 0 ? (double) byteCount / packetCount : 0.0;
////
////        long maxSrcCount = srcIpCounts.values().stream().mapToLong(Long::longValue).max().orElse(0L);
////        double topSrcShare = packetCount > 0 ? (double) maxSrcCount / packetCount : 0.0;
////        double newFlowsPerSec = activeFlows.size();
////
////        writer.printf(Locale.US, "%d,%.2f,%.2f,%.2f,%d,%d,%d,%d,%d,%d,%.4f,%.2f%n",
////                windowStartMs, packetsPerSec, bytesPerSec, meanPktLen,
////                tcpCount, udpCount, icmpCount,
////                uniqueSrcIps.size(), uniqueDstIps.size(), uniqueDstPorts.size(),
////                topSrcShare, newFlowsPerSec);
////    }
////}
