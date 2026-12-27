import { describe, it, expect } from "vitest";
import { authorKey, couldBeSameAuthor } from "@/lib/nameMatch";

describe("couldBeSameAuthor", () => {
  it("tells two different authors apart", () => {
    // The pair the Duplicates page grouped by title alone.
    expect(couldBeSameAuthor("Anthony Ryan", "Deborah Falaye")).toBe(false);
    expect(couldBeSameAuthor("John Smith", "Jane Smith")).toBe(false);
    expect(couldBeSameAuthor("Anthony Ryan", "Anthony Horowitz")).toBe(false);
    expect(couldBeSameAuthor("J. Smith", "Kate Smith")).toBe(false);
    expect(couldBeSameAuthor("田中太郎", "王小明")).toBe(false);
    // Review findings on PR 131.
    expect(couldBeSameAuthor("Ed Smith", "John Smith")).toBe(false);
    expect(couldBeSameAuthor("John Romita Jr.", "John Romita Sr.")).toBe(false);
    expect(couldBeSameAuthor("John Smith", "John Doe and Jane Smith")).toBe(false);
    expect(couldBeSameAuthor("S. Smith", "Kate Smith")).toBe(false);
    expect(couldBeSameAuthor("J. R. Smith", "John A. Smith")).toBe(false);
    expect(couldBeSameAuthor("Le Guin, Ursula K.", "Ursula K. Vernon")).toBe(false);
    expect(couldBeSameAuthor("Ed Smith", "E. Jones")).toBe(false);
    // Review findings on PR 132.
    expect(couldBeSameAuthor("Le Guin, U.", "Le Guin, A.")).toBe(false);
    expect(couldBeSameAuthor("John Smith, A. Jones", "John Jones")).toBe(false);
    expect(couldBeSameAuthor("John Smith", "John S. Jones")).toBe(false);
    expect(couldBeSameAuthor("John R. Smith", "J. S. Roberts")).toBe(false);
    // Second review on PR 132.
    expect(couldBeSameAuthor("Clarke, Arthur Charles", "Susanna Clarke")).toBe(false);
    expect(couldBeSameAuthor("John Smith", "Jane J. Smith")).toBe(false);
    expect(couldBeSameAuthor("John R. Smith", "R. J. Smith")).toBe(false);
    expect(couldBeSameAuthor("John Romita Jr.", "John R. Jones Jr.")).toBe(false);
    expect(couldBeSameAuthor("Smith, John Jr.", "John Smith Sr.")).toBe(false);
    // Third review on PR 132.
    expect(couldBeSameAuthor("John S.", "Deborah Falaye")).toBe(false);
    expect(couldBeSameAuthor("John S.", "John Jones")).toBe(false);
    expect(couldBeSameAuthor("John A. Smith", "Smith B. John")).toBe(false);
    // Review of PR 132's last version.
    expect(couldBeSameAuthor("JRR Tolkien", "J.R.S. Tolkien")).toBe(false);
    expect(couldBeSameAuthor("JRR Tolkien", "J. Alice Tolkien")).toBe(false);
    // Review of PR 133.
    expect(couldBeSameAuthor("JR Ward", "Alice Ward")).toBe(false);
    // Review of PR 135.
    expect(couldBeSameAuthor("Smith, John Jr.", "James John Jr.")).toBe(false);
    expect(couldBeSameAuthor("John Ng", "John Nash")).toBe(false);
  });

  it("matches the same author written differently", () => {
    expect(couldBeSameAuthor("Anthony Ryan", "anthony  ryan")).toBe(true);
    expect(couldBeSameAuthor("Ryan, Anthony", "Anthony Ryan")).toBe(true);
    expect(couldBeSameAuthor("Gabriel García Márquez", "Gabriel Garcia Marquez")).toBe(true);
    expect(couldBeSameAuthor("George R. R. Martin", "George Martin")).toBe(true);
    expect(couldBeSameAuthor("Martin, George R.R.", "George R. R. Martin")).toBe(true);
    expect(couldBeSameAuthor("M. Miller", "Madeline Miller")).toBe(true);
    expect(couldBeSameAuthor("JRR Tolkien", "J.R.R. Tolkien")).toBe(true);
    expect(couldBeSameAuthor("Fyodor Dostoyevsky", "Fyodor Dostoevsky")).toBe(true);
    expect(couldBeSameAuthor("Tolkien, J.R.R.", "John Ronald Reuel Tolkien")).toBe(true);
    expect(couldBeSameAuthor("V.E. Schwab", "Victoria Schwab")).toBe(true);
    expect(couldBeSameAuthor("Arthur C. Clarke", "A. Charles Clarke")).toBe(true);
    expect(couldBeSameAuthor("Le Guin, Ursula K.", "Ursula K. Le Guin")).toBe(true);
    expect(couldBeSameAuthor("Le Guin, U.", "Ursula Le Guin")).toBe(true);
    expect(couldBeSameAuthor("J. K. Rowling, Stephen King", "J. K. Rowling")).toBe(true);
    expect(couldBeSameAuthor("John Smith, A. Jones", "Adam Jones")).toBe(true);
    expect(couldBeSameAuthor("Clarke, Arthur Charles", "Arthur C. Clarke")).toBe(true);
    expect(couldBeSameAuthor("Ursula Le Guin", "Ursula K. Le Guin")).toBe(true);
    expect(couldBeSameAuthor("Liu Cixin", "Cixin Liu")).toBe(true);
    expect(couldBeSameAuthor("Smith, John Jr.", "John Smith Jr.")).toBe(true);
    expect(couldBeSameAuthor("Al Ewing", "A. Ewing")).toBe(true);
    expect(couldBeSameAuthor("John S.", "John Smith")).toBe(true);
    expect(couldBeSameAuthor("Liu Cixin", "C. Liu")).toBe(true);
    expect(couldBeSameAuthor("JK Rowling", "J. K. Rowling")).toBe(true);
    expect(couldBeSameAuthor("JR Ward", "J. R. Ward")).toBe(true);
    expect(couldBeSameAuthor("Le Guin Ursula K.", "Ursula K. Le Guin")).toBe(true);
    expect(couldBeSameAuthor("Tolkien JRR", "Tolkien J. R. R.")).toBe(true);
    expect(couldBeSameAuthor("Tolkien John Ronald Reuel", "Tolkien J.")).toBe(true);
    expect(couldBeSameAuthor("King Jr. Martin Luther", "Martin Luther King Jr.")).toBe(true);
    expect(couldBeSameAuthor("Lê Minh Khuê", "Minh Khuê Lê")).toBe(true);
    expect(couldBeSameAuthor("John Smith", "J. Smith")).toBe(true);
    expect(couldBeSameAuthor("John Romita Jr.", "John Romita")).toBe(true);
    expect(couldBeSameAuthor("Neil Gaiman (ed.)", "Neil Gaiman")).toBe(true);
  });

  it("matches when one field names more people than the other", () => {
    expect(couldBeSameAuthor("Brandon Sanderson", "Brandon Sanderson and Dan Wells")).toBe(true);
    expect(couldBeSameAuthor("Cixin Liu", "Cixin Liu, Ken Liu (Translator)")).toBe(true);
    expect(couldBeSameAuthor("Sanderson, Brandon; Wells, Dan", "Brandon Sanderson & Dan Wells")).toBe(true);
    expect(couldBeSameAuthor("Anthony Ryan", "Anthony Ryan, narrated by Steven Brand")).toBe(true);
    expect(couldBeSameAuthor("Brandon Sanderson, Dan Wells", "Brandon Sanderson & Mary Robinette Kowal")).toBe(false);
  });

  it("treats a missing or placeholder author as unknown, not different", () => {
    expect(couldBeSameAuthor(null, "Anthony Ryan")).toBe(true);
    expect(couldBeSameAuthor("", "Anthony Ryan")).toBe(true);
    expect(couldBeSameAuthor("Unknown", "Anthony Ryan")).toBe(true);
    expect(authorKey("Various Authors")).toBeNull();
  });
});
