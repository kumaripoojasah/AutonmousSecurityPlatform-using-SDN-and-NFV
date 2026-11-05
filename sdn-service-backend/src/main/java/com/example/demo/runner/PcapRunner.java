package com.example.demo.runner;

import com.example.demo.ids.pcap.PcapFeatureExtractionService;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

import java.nio.file.Path;
import java.nio.file.Paths;

@Component
public class PcapRunner implements CommandLineRunner {

    private final PcapFeatureExtractionService pcapService;

    public PcapRunner(PcapFeatureExtractionService pcapService) {
        this.pcapService = pcapService;
    }

    @Override
    public void run(String... args) throws Exception {
        for (String arg : args) {
            if (arg.startsWith("--pcap=")) {
                String pcapStr = arg.split("=")[1];
                Path pcapPath = Paths.get(pcapStr);

                // Derive CSV filename in the same directory as the source PCAP
                String csvStr = pcapStr.endsWith(".pcap")
                        ? pcapStr.replace(".pcap", ".csv")
                        : pcapStr + ".csv";
                Path csvPath = Paths.get(csvStr);

                System.out.println("Processing PCAP file: " + pcapPath.toAbsolutePath());

                pcapService.convertPcapToCsv(pcapPath, csvPath);

                System.out.println("Generated CSV reference file at: " + csvPath.toAbsolutePath());
            }
        }
    }
}