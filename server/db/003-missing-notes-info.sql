-- Migration 003: an edition without Napomene plays with the default rules; that is information,
-- not something the host has to review.
UPDATE import_issues SET severity = 'info' WHERE kind = 'rule' AND message LIKE 'Izdanje nema Napomene%';
