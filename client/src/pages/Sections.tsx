import { AiModelSettings } from "../components/AiModelSettings";
import { AnimationPreference } from "../components/AnimationPreference";
import { EmptyState, PageHeader } from "../components/PageHeader";

const later = "This section is part of a later build phase. No data or content is shown until it exists.";

export const Analytics = () => (
  <>
    <PageHeader title="Analytics" subtitle="Competency, time, scores, consistency and weak areas." />
    <EmptyState title="No data yet">Analytics are derived from real attempts and study sessions only.</EmptyState>
  </>
);

export const Settings = () => (
  <>
    <PageHeader title="Settings" subtitle="Study hours, timezone and AI preferences." />
    <AnimationPreference />
    <AiModelSettings />
    <EmptyState title="Settings not editable yet">{later}</EmptyState>
  </>
);

export const NotFound = () => (
  <>
    <PageHeader title="Page not found" />
    <EmptyState title="That page does not exist.">Use the navigation to go back.</EmptyState>
  </>
);
