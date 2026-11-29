/**
 * The three tabs a run reads and the headers of the columns it reads, as the owner confirmed them (BR180.1, BR180.2).
 * Tabs are found by name and columns by header text, both in the comparison form of BR180.18. Every other tab and
 * column is ignored. These are fixed texts, so the report may print them.
 */
export const TABS = {
  families: {
    name: "Szülők elérhetősége",
    columns: {
      parentName: "Szülő név",
      childName: "Gyerek neve",
      phone: "Telefonszám",
      email: "Email cím",
      residence: "Lakhely",
      occupation: "Foglalkozás",
      hobby: "Hobbi",
      support: "Amivel a közösséget támogatod",
    },
  },
  todo: {
    name: "Kertfejlesztés",
    columns: {
      topic: "Téma",
      status: "Státusz",
      priority: "Prio",
      subtask: "Részfeladat",
      materials: "Eszköz / anyagszükséglet",
      when: "Mikor? / Meddig?",
      progressNote: "Státusz (hol tartunk?)",
      otherNote: "Egyéb megjegyzés",
    },
  },
  books: {
    name: "Könyvtár",
    columns: {
      title: "Cím",
      authors: "Író(k)",
      description: "Miről szól? (röviden)",
      owner: "Kinek a könyve?",
    },
  },
} as const;

export type TabId = keyof typeof TABS;
export type ColumnId<Tab extends TabId = TabId> = {
  [Each in Tab]: keyof (typeof TABS)[Each]["columns"] & string;
}[Tab];

/** The header row is looked for, by its content, among this many of a tab's first non-empty rows. */
export const HEADER_SEARCH_ROWS = 20;
/** More non-empty rows than this in a read tab stops the run (NFR1.6). */
export const ROW_LIMIT = 2000;
