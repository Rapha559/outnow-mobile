export type SeatingTemplate = {
  id: string;
  name: string;
  venueName: string | null;
  city: string | null;
  sectionCount: number;
  seatCount: number;
};

export function searchTemplates(templates: SeatingTemplate[], query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return templates.filter(t => {
    const description = [t.name, t.venueName, t.city].join(' ').toLowerCase();
    return words.every(word => description.includes(word));
  });
}

// Deep links are hints only. Only the current account's setup response can
// populate a draft, and the server checks ownership again on submission.
export function draftTemplate(templates: SeatingTemplate[], country: string, id: unknown) {
  if (country !== 'GB' || typeof id !== 'string') return undefined;
  return templates.find(t => t.id === id && t.seatCount > 0);
}
