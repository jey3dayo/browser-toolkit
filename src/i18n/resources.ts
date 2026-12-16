import { chatgptAuth } from "@/i18n/resources/chatgpt";
import {
  actions,
  calendarPane,
  history,
  overlay,
} from "@/i18n/resources/context-actions";
import {
  background,
  common,
  content,
  contextMenu,
  debug,
  navigation,
  notifications,
  popup,
  settings,
  sidebar,
  theme,
} from "@/i18n/resources/extension";
import { notionPane } from "@/i18n/resources/notion";
import { imageZoom, tablePane, tableSort } from "@/i18n/resources/page-tools";
import {
  searchBlocklist,
  searchEngines,
  searchGroups,
} from "@/i18n/resources/search";
import {
  clipboard,
  createLink,
  linkFormat,
  qrCodeOverlay,
  templates,
  templatesPane,
} from "@/i18n/resources/utilities";

export const resources = {
  ja: {
    translation: {
      actions,
      background,
      calendarPane,
      chatgptAuth,
      clipboard,
      common,
      content,
      contextMenu,
      createLink,
      debug,
      history,
      imageZoom,
      linkFormat,
      navigation,
      notifications,
      notionPane,
      overlay,
      popup,
      qrCodeOverlay,
      searchBlocklist,
      searchEngines,
      searchGroups,
      settings,
      sidebar,
      tablePane,
      tableSort,
      templates,
      templatesPane,
      theme,
    },
  },
} as const;
