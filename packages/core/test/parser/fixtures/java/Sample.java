package com.acme.sample;

import java.util.List;

@Deprecated
public class Sample {
  private final List<String> items;
  public int count;

  public Sample(List<String> items) {
    this.items = items;
  }

  @Override
  public String toString() {
    return "sample";
  }
}

interface Marker {
  void mark();
}

enum Color {
  RED,
  GREEN
}

record Point(int x, int y) {}
