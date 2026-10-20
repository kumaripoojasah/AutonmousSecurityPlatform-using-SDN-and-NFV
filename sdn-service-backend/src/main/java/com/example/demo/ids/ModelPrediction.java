package com.example.demo.ids;

/** Parsed model response. score may be null if the model does not return one. */
public record ModelPrediction(String label, Double score, String modelVersion) {}
