(function(root){
  'use strict';

  function fingerprint(entry){
    return JSON.stringify(entry ? { id:entry.id, title:entry.title, body:entry.body, updatedAt:entry.updatedAt } : null);
  }

  function draft(date, entry){
    return { date, title:entry?.title || '', body:entry?.body || '', base:fingerprint(entry) };
  }

  function dirty(draft, entry){
    return draft.title !== (entry?.title || '') || draft.body !== (entry?.body || '');
  }

  function search(entries, query){
    const terms = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter(entry => {
      const text = [entry.date, entry.title, entry.body].join('\n').toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    }).sort((first, second) => second.date.localeCompare(first.date));
  }

  function saveStatus(draft, entry, validDate){
    if (!validDate || !draft.body.trim()) return 'empty';
    if (draft.base !== fingerprint(entry)) return 'changed';
    return dirty(draft, entry) ? 'save' : 'unchanged';
  }

  function update(draft, now){
    return { title:draft.title, body:draft.body, updatedAt:now };
  }

  root.ZhiwoDiary = { fingerprint, draft, dirty, search, saveStatus, update };
})(globalThis);
