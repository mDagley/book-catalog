import { describe, it, expect } from "vitest";
import {
  catalogCsv,
  copiesCsv,
  decorCsv,
  catalogFormats,
  csvCell,
  exportFilename,
  readingCsv,
  tbrCsv,
  toCsv,
} from "@/lib/csvExport";
import { isPublicRequest } from "@/lib/publicRoutes";

function lines(csv: string): string[] {
  expect(csv.endsWith("\r\n")).toBe(true);
  return csv.slice(0, -2).split("\r\n");
}

describe("csvCell", () => {
  it("leaves plain text alone and blanks null", () => {
    expect(csvCell("Piranesi")).toBe("Piranesi");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(4.5)).toBe("4.5");
  });

  it("quotes commas, quotes, line breaks and edge spaces", () => {
    expect(csvCell("Clarke, Susanna")).toBe('"Clarke, Susanna"');
    expect(csvCell('The "Best" Book')).toBe('"The ""Best"" Book"');
    expect(csvCell("Line\nTwo")).toBe('"Line\nTwo"');
    expect(csvCell(" padded")).toBe('" padded"');
  });

  it("keeps accented and non-Latin text as is", () => {
    expect(csvCell("Abby Jiménez")).toBe("Abby Jiménez");
    expect(csvCell("ノルウェイの森")).toBe("ノルウェイの森");
  });

  it("puts an apostrophe before text that a spreadsheet would run as a formula", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-ology")).toBe("'-ology");
    expect(csvCell("@home")).toBe("'@home");
    expect(csvCell("=a,b")).toBe("\"'=a,b\"");
  });
});

describe("toCsv", () => {
  it("writes a header row and CRLF-separated rows", () => {
    expect(toCsv(["a", "b"], [["1", null], ["x,y", 2]])).toBe('a,b\r\n1,\r\n"x,y",2\r\n');
  });
});

describe("catalogCsv", () => {
  const base = {
    id: "b1",
    title: "The Fifth Season",
    author: "Jemisin, N. K.",
    isbn: "9780316229296",
    readStatus: "READ",
    rating: 4.5,
    finishedOn: new Date("2026-03-04T00:00:00Z"),
    physicalFormats: ["PAPERBACK", "HARDCOVER", "PAPERBACK"],
    ebookCopies: 1,
    audiobookCopies: 0,
    genre: "Fantasy",
    themes: ["found family", "Climate"],
    shelfTags: ["Jonathan's", "Shared"],
  };

  it("lists formats once each, print first", () => {
    expect(catalogFormats(base)).toBe("Hardcover; Paperback; Ebook");
    expect(catalogFormats({ physicalFormats: [], ebookCopies: 0, audiobookCopies: 2 })).toBe("Audiobook");
  });

  it("writes status labels, copy counts and dates", () => {
    const [header, row] = lines(catalogCsv([base]));
    expect(header).toBe(
      "id,title,author,status,rating,finished_date,formats,print_copies,ebook_copies,audiobook_copies,total_copies,isbn,print_isbns,ebook_isbns,audiobook_isbns,isbn_review,genre,themes,tags,category,young_adult_category,series,series_position,language",
    );
    expect(row).toBe(
      `b1,The Fifth Season,"Jemisin, N. K.",Read,4.5,2026-03-04,Hardcover; Paperback; Ebook,3,1,0,4,9780316229296,,,,,Fantasy,found family; Climate,Jonathan's; Shared,,,,,`,
    );
  });

  it("leaves empty fields blank", () => {
    const [, row] = lines(
      catalogCsv([
        { ...base, author: null, isbn: null, readStatus: null, rating: null, finishedOn: null, genre: null, themes: [], shelfTags: [] },
      ]),
    );
    expect(row).toBe("b1,The Fifth Season,,,,,Hardcover; Paperback; Ebook,3,1,0,4,,,,,,,,,,,,,");
  });

  it("writes the category, series and language last", () => {
    const [, row] = lines(
      catalogCsv([{ ...base, category: "Fantasy", seriesName: "The Broken Earth", seriesPosition: 1.5, language: "English" }]),
    );
    expect(row.endsWith(",Jonathan's; Shared,Fantasy,,The Broken Earth,1.5,English")).toBe(true);
  });

  it("writes each format's own ISBNs and the review reasons (issue #137)", () => {
    const [, row] = lines(
      catalogCsv([
        {
          ...base,
          isbn: "9781508211457",
          printIsbns: ["9781501160769", "9781501160769"],
          ebookIsbns: [],
          audiobookIsbns: ["9781508211457"],
          isbnReview: ["unplaced", "print_has_audiobook_isbn"],
        },
      ]),
    );
    expect(row).toContain(",9781508211457,9781501160769,,9781508211457,unplaced; print_has_audiobook_isbn,Fantasy,");
  });

  it("writes On Hold and Did Not Finish in the site's words", () => {
    const csv = catalogCsv([
      { ...base, readStatus: "ON_HOLD" },
      { ...base, readStatus: "DID_NOT_FINISH" },
    ]);
    expect(csv).toContain(",On Hold,");
    expect(csv).toContain(",Did Not Finish,");
  });
});

describe("decorCsv", () => {
  it("writes tags and each kind of Goes with apart", () => {
    const [header, row] = lines(
      decorCsv([
        {
          id: "d1",
          label: "Ship",
          filename: "abc.png",
          size: "small",
          onShelf: true,
          plainTags: ["sci-fi", "bookend"],
          ties: { category: ["Sci-fi"], author: ["Sanderson, Brandon"], series: ["Skyward"], book: [] },
        },
      ]),
    );
    expect(header).toBe(
      "id,name,picture,tags,size,on_shelf,goes_with_categories,goes_with_authors,goes_with_series,goes_with_books",
    );
    expect(row).toBe('d1,Ship,abc.png,sci-fi; bookend,small,yes,Sci-fi,"Sanderson, Brandon",Skyward,');
  });
});

describe("copiesCsv", () => {
  it("writes one row per print copy with its place among the book's copies", () => {
    const [header, row] = lines(
      copiesCsv([
        {
          id: "c1",
          bookId: "b1",
          title: "Oathbringer",
          author: "Sanderson, Brandon",
          seriesName: "Stormlight",
          seriesPosition: 3,
          copyNumber: 2,
          copyCount: 2,
          format: "MASS_MARKET",
          edition: "UK",
          publisher: "Gollancz",
          publishYear: 2018,
          isbn: null,
        },
      ]),
    );
    expect(header).toBe("id,book_id,title,author,series,series_position,copy,format,edition,publisher,publish_year,isbn");
    expect(row).toBe('c1,b1,Oathbringer,"Sanderson, Brandon",Stormlight,3,2 of 2,Mass Market,UK,Gollancz,2018,');
  });
});

describe("tbrCsv", () => {
  it("writes priority labels, release dates and where the row came from", () => {
    const [header, a, b] = lines(
      tbrCsv([
        {
          id: "t1",
          title: "Yesteryear",
          author: "Caro Claire Burke",
          isbn: null,
          priority: "HIGH",
          releaseDate: new Date("2027-01-20T00:00:00Z"),
          source: "MANUAL",
          genre: "Thriller",
          themes: ["time travel"],
          shelfTags: ["Mine"],
        },
        {
          id: "t2",
          title: "Babel",
          author: null,
          isbn: "123",
          priority: null,
          releaseDate: null,
          source: "GOODREADS",
          genre: null,
          themes: [],
          shelfTags: [],
        },
      ]),
    );
    expect(header).toBe("id,title,author,priority,release_date,added_in_app,isbn,genre,themes,tags");
    expect(a).toBe("t1,Yesteryear,Caro Claire Burke,High,2027-01-20,yes,,Thriller,time travel,Mine");
    expect(b).toBe("t2,Babel,,,,no,123,,,");
  });
});

describe("readingCsv", () => {
  it("writes tracker statuses, half-star ratings, sources and the linked book", () => {
    const [header, a, b] = lines(
      readingCsv([
        {
          id: "r1",
          title: "Shuggie Bain",
          author: "Douglas Stuart",
          status: "READ",
          rating: 3.5,
          finishedOn: new Date("2025-11-30T00:00:00Z"),
          source: "LIBRARY",
          bookId: null,
          genre: "Literary Fiction",
          themes: ["addiction", "Glasgow"],
        },
        {
          id: "r2",
          title: "Piranesi",
          author: "Susanna Clarke",
          status: "READING",
          rating: null,
          finishedOn: null,
          source: null,
          bookId: "b9",
          genre: null,
          themes: [],
        },
      ]),
    );
    expect(header).toBe("id,title,author,status,rating,finished_date,source,catalog_book_id,genre,themes");
    expect(a).toBe("r1,Shuggie Bain,Douglas Stuart,Read,3.5,2025-11-30,Library,,Literary Fiction,addiction; Glasgow");
    expect(b).toBe("r2,Piranesi,Susanna Clarke,Currently Reading,,,,b9,,");
  });
});

describe("exportFilename", () => {
  it("names the list and the day", () => {
    expect(exportFilename("tbr", new Date("2026-12-22T06:00:00Z"))).toBe("book-catalog-tbr-2026-12-22.csv");
  });
});

describe("export routes", () => {
  it("stay behind the login", () => {
    const headers = new Headers();
    for (const path of ["/export", "/export/catalog", "/export/copies", "/export/tbr", "/export/reading"]) {
      expect(isPublicRequest(path, "GET", headers)).toBe(false);
    }
  });
});
