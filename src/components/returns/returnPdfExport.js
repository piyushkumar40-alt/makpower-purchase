import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

function formatShortDate(dateStr) {
  if (!dateStr) return "-";
  const str = String(dateStr).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1].slice(2)}`;
  }
  return str;
}

function formatShortTime(timeStr) {
  if (!timeStr) return "-";
  const str = String(timeStr).trim();
  const match = str.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return str.toUpperCase();
  let hours = parseInt(match[1], 10);
  const mins = match[2];
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, "0")}-${mins}${ampm}`;
}

export function getDraftPendencyInfo(batch) {
  if (!batch || batch.status !== "draft") return null;
  const baseStr = batch.receiveDate || (batch.createdAt ? String(batch.createdAt).slice(0, 10) : "");
  if (!baseStr) {
    return { daysElapsed: 0, daysLeft: 5, isOverdue: false, label: "5 days left", level: "ok" };
  }
  const parsed = new Date(`${baseStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { daysElapsed: 0, daysLeft: 5, isOverdue: false, label: "5 days left", level: "ok" };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.max(0, Math.floor((today.getTime() - parsed.getTime()) / 86400000));
  const daysLeft = 5 - diffDays;
  if (daysLeft < 0) {
    const over = Math.abs(daysLeft);
    return {
      daysElapsed: diffDays,
      daysLeft,
      isOverdue: true,
      label: `Overdue ${over}d (${diffDays}d pending)`,
      level: "overdue"
    };
  }
  if (daysLeft <= 1) {
    return {
      daysElapsed: diffDays,
      daysLeft,
      isOverdue: false,
      label: daysLeft === 0 ? `Due Today (${diffDays}/5d)` : `1 day left (${diffDays}/5d)`,
      level: "warning"
    };
  }
  return {
    daysElapsed: diffDays,
    daysLeft,
    isOverdue: false,
    label: `${daysLeft} days left (${diffDays}/5d)`,
    level: "ok"
  };
}

function getItemNumericParts(it) {
  const recvQty = Number(it.qtyReceived !== null && it.qtyReceived !== undefined ? it.qtyReceived : it.qty) || 0;
  const custQty =
    it.customerQty === null || it.customerQty === undefined || it.customerQty === ""
      ? null
      : Number(it.customerQty);
  const rawOw = it.owQty !== undefined && it.owQty !== null && it.owQty !== "" ? it.owQty : it.ow;
  const parsedOw = rawOw === undefined || rawOw === null || rawOw === "" || String(rawOw).trim().toLowerCase() === "no" || String(rawOw).trim().toLowerCase() === "yes"
    ? 0
    : Number(rawOw);
  const owQty = Number.isFinite(parsedOw) && parsedOw >= 0 ? parsedOw : 0;
  const rplcQty = Math.max(0, recvQty - owQty);
  const diffQty = custQty === null || !Number.isFinite(custQty) ? null : Math.max(0, recvQty - custQty);
  return { recvQty, custQty, owQty, rplcQty, diffQty };
}

export function downloadReturnBatchPdf(batch, options = {}) {
  if (!batch) return;
  const useCanonicalOnly = Boolean(options?.useCanonicalOnly);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const partyHeader = String(batch.partyName || "").toUpperCase();
  const rplcText = `REPLACEMENT NO-${String(batch.replacementNo || "").toUpperCase()}`;
  const parcelText = `PARCEL-${batch.parcelQty ?? ""}`;
  const recDateText = `RECEIVE DATE-${formatShortDate(batch.receiveDate)}`;
  const openDateText = `OPEN DATE-${formatShortDate(batch.openDate)}`;
  const timeText = `TIME-${formatShortTime(batch.openTime)}`;

  const items = Array.isArray(batch.items) ? batch.items : [];
  const bodyRows = items.length > 0
    ? items.map((it, idx) => {
        const rem = String(it.remarks || "").trim();
        const remarksCell = rem ? rem.toUpperCase() : "";
        const itemLabel = useCanonicalOnly
          ? String(it.itemName || "")
          : String(it.displayItemName || it.itemName || "");
        const { rplcQty } = getItemNumericParts(it);
        return [
          String(idx + 1),
          itemLabel.toUpperCase(),
          String(it.category || "").toUpperCase(),
          String(rplcQty),
          "",
          remarksCell
        ];
      })
    : [["1", "-", "-", "0", "", "DRAFT - NO ITEMS YET"]];

  autoTable(doc, {
    startY: 12,
    margin: { left: 10, right: 10, top: 12, bottom: 12 },
    theme: "grid",
    head: [
      [
        {
          content: partyHeader,
          colSpan: 6,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 9.5,
            halign: "left",
            valign: "middle",
            cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 }
          }
        }
      ],
      [
        {
          content: rplcText,
          colSpan: 2,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: parcelText,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: recDateText,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: openDateText,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: timeText,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        }
      ],
      [
        { content: "SL NO.", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "MODEL", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "CATEGORY", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "RPLC", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "LOCATION", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "REMARKS", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } }
      ]
    ],
    body: bodyRows,
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      fontStyle: "bold",
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.35,
      halign: "center",
      valign: "middle",
      cellPadding: { top: 2, bottom: 2, left: 2.5, right: 2.5 }
    },
    columnStyles: {
      0: { cellWidth: 16 },
      1: { cellWidth: 42 },
      2: { cellWidth: 32 },
      3: { cellWidth: 28 },
      4: { cellWidth: 34 },
      5: { cellWidth: 38 }
    }
  });

  const safeParty = String(batch.partyName || "Party").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 30);
  const safeRep = String(batch.replacementNo || "Return").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 20);
  doc.save(`Replacement_${safeRep}_${safeParty}.pdf`);
}

export function downloadReturnDetailPdf(batch, options = {}) {
  if (!batch) return;
  const useCanonicalOnly = Boolean(options?.useCanonicalOnly);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

  const partyHeader = String(batch.partyName || "").toUpperCase();
  const rplcText = `REPLACEMENT NO-${String(batch.replacementNo || "").toUpperCase()}`;
  const parcelText = `PARCEL-${batch.parcelQty ?? ""}`;
  const recDateText = `RECEIVE DATE-${formatShortDate(batch.receiveDate)}`;
  const openDateText = `OPEN DATE-${formatShortDate(batch.openDate)}`;
  const timeText = `TIME-${formatShortTime(batch.openTime)}`;

  const items = Array.isArray(batch.items) ? batch.items : [];
  const bodyRows = items.length > 0
    ? items.map((it, idx) => {
        const rem = String(it.remarks || "").trim();
        const remarksCell = rem ? rem.toUpperCase() : "";
        const itemLabel = useCanonicalOnly
          ? String(it.itemName || "")
          : String(it.displayItemName || it.itemName || "");
        const { recvQty, custQty, owQty, rplcQty, diffQty } = getItemNumericParts(it);
        return [
          String(idx + 1),
          itemLabel.toUpperCase(),
          "",
          custQty === null ? "" : String(custQty),
          String(recvQty),
          diffQty === null ? "" : String(diffQty),
          owQty > 0 ? String(owQty) : "",
          String(rplcQty),
          remarksCell
        ];
      })
    : [["1", "-", "", "", "0", "", "", "0", "DRAFT - NO ITEMS YET"]];

  autoTable(doc, {
    startY: 10,
    margin: { left: 8, right: 8, top: 10, bottom: 10 },
    theme: "grid",
    head: [
      [
        {
          content: partyHeader,
          colSpan: 5,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 9.5,
            halign: "left",
            valign: "middle",
            cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 }
          }
        },
        {
          content: "REPLACEMENT DETAIL",
          colSpan: 4,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 9.5,
            halign: "center",
            valign: "middle",
            cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 }
          }
        }
      ],
      [
        {
          content: rplcText,
          colSpan: 2,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: parcelText,
          colSpan: 2,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: recDateText,
          colSpan: 2,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: openDateText,
          colSpan: 2,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        },
        {
          content: timeText,
          styles: {
            fillColor: [146, 208, 80],
            textColor: [0, 0, 0],
            fontStyle: "bold",
            fontSize: 8.5,
            halign: "left"
          }
        }
      ],
      [
        { content: "SL NO.", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "MODEL", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "BATTERY", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "CUSTOMER\nQTY", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "RECEIVED\nQTY", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "DIFF.", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "O/W", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "RPLC", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } },
        { content: "REMARKS", styles: { fillColor: [255, 0, 0], textColor: [255, 255, 255], fontStyle: "bold", halign: "center" } }
      ]
    ],
    body: bodyRows,
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      fontStyle: "bold",
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.35,
      halign: "center",
      valign: "middle",
      cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }
    },
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 46 },
      2: { cellWidth: 28 },
      3: { cellWidth: 26 },
      4: { cellWidth: 26 },
      5: { cellWidth: 18 },
      6: { cellWidth: 18 },
      7: { cellWidth: 20 },
      8: { cellWidth: 85 }
    }
  });

  const safeParty = String(batch.partyName || "Party").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 30);
  const safeRep = String(batch.replacementNo || "Return").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 20);
  doc.save(`Replacement_Detail_${safeRep}_${safeParty}.pdf`);
}
