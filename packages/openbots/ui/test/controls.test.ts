import { describe, it, expect } from "bun:test"
import {
  // DS-02
  Button,
  IconButton,
  SplitButton,
  TextInput,
  Textarea,
  Select,
  Checkbox,
  RadioGroup,
  RadioItem,
  Switch,
  SegmentedControl,
  Card,
  Badge,
  Divider,
  // DS-03
  MultiSelect,
  Slider,
  FileUpload,
  Skeleton,
  Alert,
  Surface,
  Heading,
  Text,
  Breadcrumbs,
  Toolbar,
} from "../src/index"

describe("@openbots/ui controls public API", () => {
  it("exports all 13 core controls in DS-02 scope", () => {
    expect(Button).toBeDefined()
    expect(IconButton).toBeDefined()
    expect(SplitButton).toBeDefined()
    expect(TextInput).toBeDefined()
    expect(Textarea).toBeDefined()
    expect(Select).toBeDefined()
    expect(Checkbox).toBeDefined()
    expect(RadioGroup).toBeDefined()
    expect(RadioItem).toBeDefined()
    expect(Switch).toBeDefined()
    expect(SegmentedControl).toBeDefined()
    expect(Card).toBeDefined()
    expect(Badge).toBeDefined()
    expect(Divider).toBeDefined()
  })

  it("exports all 9 missing primitives in DS-03 scope", () => {
    expect(MultiSelect).toBeDefined()
    expect(Slider).toBeDefined()
    expect(FileUpload).toBeDefined()
    expect(Skeleton).toBeDefined()
    expect(Alert).toBeDefined()
    expect(Surface).toBeDefined()
    expect(Heading).toBeDefined()
    expect(Text).toBeDefined()
    expect(Breadcrumbs).toBeDefined()
    expect(Toolbar).toBeDefined()
  })
})
