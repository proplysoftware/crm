import {
  settingsCapabilities,
  settingsGetBranch,
  settingsListPackTemplates,
  settingsListTestimonials,
  settingsListValuerProfiles,
  settingsSavePackTemplate,
  settingsSaveTestimonial,
  settingsSaveValuerProfile,
  settingsUpdateBranch,
} from "@proply/core/appraisal/services/settings"

import { type AgencyHandlers, withActor } from "../shared"

export const settingsHandlers = {
  SettingsGetBranch: ({ branchId }) => withActor((actor) => settingsGetBranch(actor, branchId)),
  SettingsUpdateBranch: ({ settings }) =>
    withActor((actor) => settingsUpdateBranch(actor, settings)),
  SettingsListPackTemplates: () => withActor(settingsListPackTemplates),
  SettingsSavePackTemplate: ({ template }) =>
    withActor((actor) => settingsSavePackTemplate(actor, template)),
  SettingsListValuerProfiles: () => withActor(settingsListValuerProfiles),
  SettingsSaveValuerProfile: ({ profile }) =>
    withActor((actor) => settingsSaveValuerProfile(actor, profile)),
  SettingsListTestimonials: () => withActor(settingsListTestimonials),
  SettingsSaveTestimonial: ({ testimonial }) =>
    withActor((actor) => settingsSaveTestimonial(actor, testimonial)),
  SettingsCapabilities: () => settingsCapabilities,
} satisfies Pick<
  AgencyHandlers,
  | "SettingsGetBranch"
  | "SettingsUpdateBranch"
  | "SettingsListPackTemplates"
  | "SettingsSavePackTemplate"
  | "SettingsListValuerProfiles"
  | "SettingsSaveValuerProfile"
  | "SettingsListTestimonials"
  | "SettingsSaveTestimonial"
  | "SettingsCapabilities"
>
