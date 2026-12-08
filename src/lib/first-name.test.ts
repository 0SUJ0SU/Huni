import { describe, expect, it } from "vitest";
import { firstName } from "./first-name";

describe("firstName", () => {
  it("takes the first word", () => {
    expect(firstName("Sari Wulandari")).toBe("Sari");
    expect(firstName("  Rani  ")).toBe("Rani");
  });

  it("skips Ibu, Bu, Pak and Bapak in front, in any case", () => {
    expect(firstName("Ibu Sari")).toBe("Sari");
    expect(firstName("bu  Ani")).toBe("Ani");
    expect(firstName("Pak Joko Santoso")).toBe("Joko");
    expect(firstName("BAPAK Hadi")).toBe("Hadi");
  });

  it("keeps every other word, even ones used as titles", () => {
    expect(firstName("Mas Budi")).toBe("Mas");
    expect(firstName("Mbak Rina")).toBe("Mbak");
    expect(firstName("Dr. Hadi")).toBe("Dr.");
    expect(firstName("Ibunda Ratna")).toBe("Ibunda");
  });

  it("keeps a name that is only an honorific, and is empty for no name", () => {
    expect(firstName("Pak")).toBe("Pak");
    expect(firstName("")).toBe("");
    expect(firstName(undefined)).toBe("");
  });
});
