import { describe, expect, it } from "vitest";
import { savedMessage, SAVED_MESSAGES } from "@/components/SavedNotice";

describe("savedMessage", () => {
  it("returns the message for each known code", () => {
    for (const [code, message] of Object.entries(SAVED_MESSAGES)) {
      expect(savedMessage(code)).toBe(message);
    }
  });

  it("uses the first value when the param repeats", () => {
    expect(savedMessage(["added", "book"])).toBe(SAVED_MESSAGES.added);
  });

  it("returns null for a missing or unknown code", () => {
    expect(savedMessage(undefined)).toBeNull();
    expect(savedMessage("")).toBeNull();
    expect(savedMessage("<script>")).toBeNull();
    expect(savedMessage("toString")).toBeNull();
  });
});
