import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import {
  WAGE_THEFT_REQUIRED,
  fillEquipmentLoan,
  fillWageTheftNotice,
  missingEquipmentLoanFields,
  missingWageTheftFields,
  type EquipmentLoanData,
  type WageTheftData,
} from "@/lib/hr-kit/forms";

const FIXTURES = path.resolve(__dirname, "../fixtures/hr-kit");
const wageTemplate = () =>
  new Uint8Array(readFileSync(path.join(FIXTURES, "wage-theft-dlse-nte-2023-11.pdf")));
const loanTemplate = () =>
  new Uint8Array(readFileSync(path.join(FIXTURES, "equipment-loan-template-2026-11.docx")));

const wage: WageTheftData = {
  employeeName: "Maria Elena Gonzalez",
  startDate: "12/15/2026",
  payRate: "$32.00 per hour",
  payBasis: "hourly",
  overtimeRate: "$48.00 per hour",
  regularPayday: "Every other Friday",
  employerLegalName: "Acton Construction, Inc. dba Acton ADU",
  employerAddress: "1257 Dell Ave, Campbell, CA 95008",
  employerPhone: "(408) 555-0100",
  carrierName: "Example Mutual Insurance Co.",
  carrierPolicyNumber: "WC-1234567",
  carrierPhone: "(800) 555-0199",
};

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

async function documentXml(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return (await zip.file("word/document.xml")?.async("string")) ?? "";
}

function inventoryRowCount(xml: string): number {
  const table = (xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? []).find((t) =>
    t.includes("Replacement cost"),
  );
  return (table?.match(/<w:tr>/g) ?? []).length - 1; // minus header row
}

const countDeduct = (s: string) => (s.match(/deduct/gi) ?? []).length;

describe("missingWageTheftFields", () => {
  it("lists every required field with human labels when empty", () => {
    const missing = missingWageTheftFields({});
    expect(missing).toHaveLength(WAGE_THEFT_REQUIRED.length);
    expect(missing).toContain("Employee name");
    expect(missing).toContain("Workers' comp policy number");
  });

  it("treats whitespace as missing and returns nothing for complete data", () => {
    expect(missingWageTheftFields({ ...wage, carrierPhone: "  " })).toEqual([
      "Workers' comp carrier telephone",
    ]);
    expect(missingWageTheftFields(wage)).toEqual([]);
  });

  it("requires the exemption text when sick leave option 4 is chosen", () => {
    expect(missingWageTheftFields({ ...wage, sickLeaveOption: 4 })).toHaveLength(1);
  });
});

describe("fillWageTheftNotice", () => {
  it("throws a ValidationError listing missing fields", async () => {
    const partial = { ...wage, overtimeRate: "", regularPayday: "" };
    await expect(fillWageTheftNotice(wageTemplate(), partial)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(fillWageTheftNotice(wageTemplate(), partial)).rejects.toThrow(
      /Overtime rate\(s\) of pay, Regular payday/,
    );
  });

  it("produces a loadable 2-page PDF whose text contains every value", async () => {
    const out = await fillWageTheftNotice(wageTemplate(), {
      ...wage,
      employerDba: "Acton ADU",
      isStaffingAgency: false,
      carrierAddress: "100 Main St, San Francisco, CA 94105",
      sickLeaveOption: 2,
    });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(2);
    const text = await pdfText(out);
    for (const key of WAGE_THEFT_REQUIRED) {
      if (key === "payBasis") continue; // recognized basis is a checkbox, not text
      expect(text).toContain(wage[key]);
    }
    expect(text).toContain("100 Main St, San Francisco, CA 94105");
    expect(text).toContain("Prepared by Sam");
  });

  it("prints an unrecognized pay basis under Other", async () => {
    const out = await fillWageTheftNotice(wageTemplate(), {
      ...wage,
      payBasis: "Per project milestone",
    });
    expect(await pdfText(out)).toContain("Per project milestone");
  });

  it("rejects values too long for their box", async () => {
    await expect(
      fillWageTheftNotice(wageTemplate(), { ...wage, payRate: "$32.00 ".repeat(20) }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

const loan: EquipmentLoanData = {
  employeeName: "Maria Elena Gonzalez",
  entityName: "Acton Construction, Inc. dba Acton ADU",
  date: "12/15/2026",
  items: [
    {
      item: "Apple iPad Air 11",
      description: "128GB, space gray, with case",
      serialNumber: "DMPX1234AB",
      replacementCost: "$649.00",
    },
    {
      item: "DeWalt DCD791 drill",
      description: "",
      serialNumber: "AT-0042",
      replacementCost: "$179.00",
    },
  ],
};

describe("missingEquipmentLoanFields", () => {
  it("flags missing top-level fields and empty items", () => {
    expect(missingEquipmentLoanFields({})).toEqual([
      "Employee name",
      "Entity name",
      "Date",
      "At least one equipment item",
    ]);
  });

  it("flags incomplete inventory rows", () => {
    const missing = missingEquipmentLoanFields({
      ...loan,
      items: [{ item: "Laptop", description: "", serialNumber: "", replacementCost: "" }],
    });
    expect(missing).toEqual(["Item 1: serial number or asset tag", "Item 1: replacement cost"]);
    expect(missingEquipmentLoanFields(loan)).toEqual([]);
  });
});

describe("fillEquipmentLoan", () => {
  it("fills names, date, and one table row per item", async () => {
    const xml = await documentXml(await fillEquipmentLoan(loanTemplate(), loan));
    expect(xml).toContain("and Maria Elena Gonzalez (&quot;Employee&quot;)");
    expect(xml).toContain("Employee printed name: Maria Elena Gonzalez");
    expect(xml).toContain("hire date of 12/15/2026");
    expect(xml).toContain("Apple iPad Air 11 - 128GB, space gray, with case (S/N DMPX1234AB)");
    expect(xml).toContain("DeWalt DCD791 drill (S/N AT-0042)");
    expect(xml).toContain("$649.00");
    expect(xml).toContain("$179.00");
    expect(inventoryRowCount(xml)).toBe(2);
    // Signature lines stay blank.
    expect(xml).toContain("Signature: ______________________________________");
  });

  it("adds rows beyond the template's five blank rows, keeping run formatting", async () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      item: `Tool ${i + 1}`,
      description: "",
      serialNumber: `SN-${i + 1}`,
      replacementCost: `$${(i + 1) * 10}.00`,
    }));
    const xml = await documentXml(await fillEquipmentLoan(loanTemplate(), { ...loan, items }));
    expect(inventoryRowCount(xml)).toBe(7);
    expect(xml).toContain("Tool 7 (S/N SN-7)");
    expect(xml).toContain("$70.00");
    expect(xml).toMatch(
      /<w:sz w:val="22"\/><w:szCs w:val="22"\/><\/w:rPr><w:t xml:space="preserve">Tool 7/,
    );
  });

  it("replaces the entity name and XML-escapes values", async () => {
    const xml = await documentXml(
      await fillEquipmentLoan(loanTemplate(), {
        ...loan,
        employeeName: "O'Brien & Sons <Test>",
        entityName: "Acton ADU Holdings, LLC",
      }),
    );
    expect(xml).toContain("between Acton ADU Holdings, LLC (");
    expect(xml).toContain("O&apos;Brien &amp; Sons &lt;Test&gt;");
  });

  it("introduces no deduction language and rejects inputs that carry it", async () => {
    const before = countDeduct(await documentXml(loanTemplate()));
    const after = countDeduct(await documentXml(await fillEquipmentLoan(loanTemplate(), loan)));
    expect(after).toBe(before);
    await expect(
      fillEquipmentLoan(loanTemplate(), {
        ...loan,
        items: [{ ...loan.items[0]!, description: "cost deducted from final paycheck" }],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("throws a ValidationError when required data is missing", async () => {
    await expect(fillEquipmentLoan(loanTemplate(), { ...loan, items: [] })).rejects.toThrow(
      /At least one equipment item/,
    );
  });
});
