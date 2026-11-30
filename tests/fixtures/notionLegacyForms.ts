export const legacyReadLaterForm = {
  clipAction: "bookmark",
  databaseId: "00000000-0000-4000-8000-000000000001",
  dataSourceId: "00000000-0000-4000-8000-000000000002",
  defaults: [],
  destinationLabel: "Previously named DB",
  id: "00000000-0000-4000-8000-000000000004",
  name: "Read later",
  revision: 1,
};

export const legacyResearchForm = {
  clipAction: "bookmark",
  databaseId: "00000000-0000-4000-8000-000000000001",
  dataSourceId: "00000000-0000-4000-8000-000000000002",
  defaults: [],
  destinationLabel: "Resolved DB",
  destinationLabelResolved: true,
  id: "00000000-0000-4000-8000-000000000005",
  name: "Research",
  revision: 7,
};

const legacyBookmarkDefaults = [
  { propertyId: "title", type: "title", value: "Fallback title" },
  { propertyId: "check", type: "checkbox", value: false },
  { propertyId: "notes", type: "rich_text", value: "Fixed note" },
] as const;

export const legacyUrlColumnForm = {
  ...legacyReadLaterForm,
  defaults: [
    ...legacyBookmarkDefaults,
    {
      propertyId: "source",
      type: "url",
      value: "https://example.test/fallback",
    },
  ],
  urlPropertyId: "source",
};

export const legacyTitleLinkForm = {
  ...legacyReadLaterForm,
  defaults: legacyBookmarkDefaults,
  defaultUrl: "https://example.test/fallback",
};

export const legacyWithdrawnTitleForm = {
  ...legacyReadLaterForm,
  defaults: [{ propertyId: "old-title", type: "title", value: "Old title" }],
};
