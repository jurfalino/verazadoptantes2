import { describe, it, expect } from 'vitest';
import {
    localizedNotification,
    NOTIFICATION_TEMPLATE_KEYS,
    notificationContent,
    renderNotification,
    templateFromMetadata,
    type NotificationLocale,
    type NotificationTemplate,
} from './notificationTemplates';

const sides = {
    survivorName: 'Julieta Paz', survivorOwner: 'María', survivorDate: '2026-10-22T15:00:00.000Z',
    absorbedName: 'Julieta Paz', absorbedOwner: 'Jon', absorbedDate: '2026-09-03T15:00:00.000Z',
};

/** One filled-in sample per key: the compiler checks every key is covered. */
const SAMPLES: { [K in NotificationTemplate['key']]: Extract<NotificationTemplate, { key: K }>['params'] } = {
    member_joined: { memberName: 'Ana', orgName: 'Patitas' },
    member_removed: { actorName: 'Marta Giménez', orgName: 'Michis' },
    contact_entry_added: { actorName: 'Ana', adopterName: 'Carla Gómez', entryType: 'phone' },
    ownership_transferred: { role: 'to', adopterName: 'Carla', actorName: 'Admin', toName: 'Ana' },
    pii_access_approved: { adopterName: 'Carla' },
    pii_access_denied: { adopterName: 'Carla', note: 'falta info' },
    pii_access_revoked: { adopterName: 'Carla' },
    pii_access_request: { requesterName: 'Ana', adopterName: 'Carla', kind: 'direct' },
    deletion_request: { requesterName: 'Ana' },
    adopter_login_blocked: { email: 'blocked@example.com', matchName: 'Pedro Paez', reason: 'low_rating' },
    adopter_flagged: { reporterName: 'Ana', reason: 'dangerous' },
    duplicate_flagged: { reporterName: 'Ana', nameA: 'María García López', nameB: 'Jonatan Urfalino' },
    inaccuracy_reported: { reporterName: 'Ana', adopterName: 'Carla Gómez', details: 'El teléfono ya no es suyo.' },
    contract_attached: { actorName: 'Ana', profileName: 'Carla', animalName: 'Luna' },
    form_attached: { actorName: 'Ana', profileName: 'Carla' },
    form_submission_owner: { submitterName: 'Juana', animalName: 'Luna', matchCount: '2' },
    form_submission_teammate: { submitterName: 'Juana', matchCount: '0', sharedByName: 'Ana' },
    contract_result_matches: { adopterName: 'Juana', animalName: 'Luna', matchCount: '1' },
    contract_result_clear: { adopterName: 'Juana', animalName: 'Luna' },
    contract_result_signed: { adopterName: 'Juana', animalName: 'Luna' },
    contract_result_teammate: { adopterName: 'Juana', animalName: 'Luna' },
    api_access: { decision: 'approve', exact: '100', fuzzy: '20' },
    api_record: { personName: 'Juana', context: 'adoption', keyName: 'Catpuccino', outcome: 'found', contactsAdded: 'email,phone' },
    api_access_requested: { requesterEmail: 'dev@example.com', tool: 'Zapier' },
    api_limit_reached: { keyName: 'Catpuccino adopciones', ownerEmail: 'dev@example.com', kind: 'exact', limit: '150' },
    merge_request: { requesterName: 'Jon', ...sides },
    merge_request_accepted: { actorName: 'María', ...sides },
    merge_request_flipped: { actorName: 'María', ...sides },
    merge_request_declined: { actorName: 'María', ...sides },
    merge_request_answered_by_teammate: { actorName: 'Ana', requesterName: 'Jon', outcome: 'accepted', ...sides },
    adopter_merged_by_rescuer: { actorName: 'Jon', ...sides },
    adopter_merged_by_admin: { disputable: '1', ...sides },
    merge_disputed: { raiserName: 'María', ...sides },
    merge_dispute_resolved: { outcome: 'undone', ...sides },
    pair_message: { fromName: 'Jon', profileName: 'Julieta Paz', message: 'Hola' },
    same_person_question: { askerName: 'Ana Gómez', applicantName: 'Laura Méndez', profileName: 'L. Méndez', animalName: 'Toto' },
    same_person_answered: { answererName: 'Patitas Sur', applicantName: 'Laura Méndez', profileName: 'L. Méndez', answer: 'different' },
    household_linked: { actorName: 'Jon', hostName: 'Pedro Paez', linkedName: 'Jonathan Urfalino' },
    household_contribution: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'contact', entryType: 'phone' },
    household_also_lives_with: { actorName: 'Jon', personName: 'Marta Paez', hostName: 'Pedro Paez' },
    household_relationship_changed: { actorName: 'Ana', personName: 'Marta Paez', relationship: 'partner', relativeName: 'Pedro Paez' },
    household_member_removed: { actorName: 'María', personName: 'Marta Paez', hostName: 'Pedro Paez', reason: 'not_living' },
    household_member_disputed: { actorName: 'Jon', personName: 'Marta Paez', hostName: 'Pedro Paez' },
    profile_renamed: { actorName: 'Jonathan U', fromName: 'Pedro Paez', toName: 'P. Paez' },
    profile_rename_undone: { actorName: 'Ana', restoredName: 'Pedro Paez', revertedName: 'P. Paez' },
    profile_content_added: { actorName: 'Ana', adopterName: 'Marta Paez', records: 'adoption:4', photos: '3', address: '1' },
};

const LOCALES: NotificationLocale[] = ['es', 'en', 'pt'];

describe('renderNotification', () => {
    it('every key renders a non-empty title and body in es, en and pt', () => {
        expect(NOTIFICATION_TEMPLATE_KEYS.sort()).toEqual(Object.keys(SAMPLES).sort());
        for (const key of NOTIFICATION_TEMPLATE_KEYS) {
            for (const locale of LOCALES) {
                const out = renderNotification({ key, params: SAMPLES[key] }, locale);
                expect(out, `${key}/${locale}`).not.toBeNull();
                expect(out!.title.trim(), `${key}/${locale} title`).not.toBe('');
                expect(out!.body.trim(), `${key}/${locale} body`).not.toBe('');
                expect(out!.title + out!.body, `${key}/${locale}`).not.toMatch(/undefined|\{\w+\}/);
            }
        }
    });

    it('en and pt are translations, not the Spanish text', () => {
        for (const key of NOTIFICATION_TEMPLATE_KEYS) {
            if (key === 'pair_message') continue; // the body is the sender's own words
            const es = renderNotification({ key, params: SAMPLES[key] }, 'es')!;
            expect(renderNotification({ key, params: SAMPLES[key] }, 'en')!.body, key).not.toBe(es.body);
        }
    });

    it('Spanish reproduces today\'s strings', () => {
        // addContactEntry.ts
        expect(renderNotification({ key: 'contact_entry_added', params: { actorName: 'Ana', adopterName: 'Carla Gómez', entryType: 'social' } }, 'es'))
            .toEqual({ title: 'Nuevo dato de contacto', body: 'Ana agregó una red social a Carla Gómez.' });
        // piiAccess.ts revoke
        expect(renderNotification({ key: 'pii_access_revoked', params: { adopterName: 'Carla' } }, 'es'))
            .toEqual({ title: 'Acceso a contacto removido', body: 'Tu acceso a los datos de contacto de Carla fue removido.' });
        // contract submit, no matches
        expect(renderNotification({ key: 'contract_result_clear', params: { adopterName: 'Juana Pérez', animalName: 'Luna' } }, 'es'))
            .toEqual({ title: 'Luna adoptado por Juana Pérez', body: 'No se encontraron registros previos para Juana Pérez. Todo en orden.' });
        // contract submit through a personal link: no search ran, so no «Todo en orden» (D2, Jon)
        expect(renderNotification({ key: 'contract_result_signed', params: { adopterName: 'Juan Pérez', animalName: 'Luna' } }, 'es'))
            .toEqual({ title: 'Luna adoptado por Juan Pérez', body: 'Juan Pérez firmó el contrato de adopción de Luna.' });
        // removed from a group (F6, Jon): who removed them, and their records stay theirs
        expect(renderNotification({ key: 'member_removed', params: { actorName: 'Marta Giménez', orgName: 'Michis' } }, 'es'))
            .toEqual({ title: 'Ya no estás en «Michis»', body: 'Marta Giménez te quitó del grupo. Lo que cargaste sigue a tu nombre.' });
        // form submit with an animal and matches (formSubmissionOwnerTitle)
        expect(renderNotification({ key: 'form_submission_owner', params: { submitterName: 'Juana', animalName: 'Luna', matchCount: '2' } }, 'es'))
            .toEqual({ title: 'Juana aplicó para Luna — 2 coincidencias', body: 'Se encontraron posibles registros previos. Tocá para revisar las respuestas y vincular.' });
        // merge request declined: «rechazó» (D30)
        expect(renderNotification({ key: 'merge_request_declined', params: { actorName: 'owner', survivorName: 'A', absorbedName: 'B' } }, 'es')!.title)
            .toBe('owner rechazó unir dos perfiles');
    });

    it('a merge of two profiles with the same name names it once (audit C8), different names keep «A → B»', () => {
        const same = { actorName: 'Ana', survivorName: 'Carla Ruiz', absorbedName: ' Carla Ruiz ' };
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: same }, 'es')!.title).toBe('Se unieron dos perfiles de Carla Ruiz');
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: same }, 'en')!.title).toBe('Two profiles of Carla Ruiz were joined');
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: same }, 'pt')!.title).toBe('Dois perfis de Carla Ruiz foram unidos');
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: { actorName: 'Ana', survivorName: 'Carla Ruiz', absorbedName: 'Carla R.' } }, 'es')!.title)
            .toBe('Se unieron dos perfiles: Carla R. → Carla Ruiz');
    });

    it('«Alguien nuevo en el hogar» names the person added when known (audit C2); older notices without it still read', () => {
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'member', personName: 'Marta Paez' } }, 'es')!.body)
            .toBe('Ana agregó a Marta Paez al hogar de Pedro Paez.');
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'member', personName: 'Marta Paez' } }, 'en')!.body)
            .toBe("Ana added Marta Paez to Pedro Paez's household.");
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'member', personName: 'Marta Paez' } }, 'pt')!.body)
            .toBe('Ana adicionou Marta Paez ao lar de Pedro Paez.');
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'member' } }, 'es')!.body)
            .toBe('Ana agregó a alguien al hogar de Pedro Paez.');
    });

    it('households as profiles: relationship words per locale, removal reasons, unknown codes render nothing', () => {
        expect(renderNotification({ key: 'household_relationship_changed', params: { actorName: 'Ana', personName: 'Marta Paez', relationship: 'partner', relativeName: 'Pedro Paez' } }, 'es')!.body)
            .toBe('Ana cambió el parentesco de Marta Paez a «pareja» (respecto de Pedro Paez).');
        expect(renderNotification({ key: 'household_relationship_changed', params: { actorName: 'Ana', personName: 'Marta Paez', relationship: 'child' } }, 'en')!.body)
            .toBe("Ana changed Marta Paez's relationship to “child”.");
        expect(renderNotification({ key: 'household_relationship_changed', params: { actorName: 'Ana', relationship: 'cousin' } }, 'pt')).toBeNull();
        expect(renderNotification({ key: 'household_member_removed', params: { actorName: 'Ana', personName: 'Lucas', hostName: 'Pedro Paez', reason: 'mistake' } }, 'es')!.body)
            .toBe('Ana quitó a Lucas del hogar de Pedro Paez porque se había cargado por error.');
        expect(renderNotification({ key: 'household_member_removed', params: { actorName: 'Ana', personName: 'Lucas', reason: 'not_living' } }, 'en')!.title)
            .toBe("Doesn't live there: Lucas");
        expect(renderNotification({ key: 'household_member_removed', params: { actorName: 'Ana', reason: 'moved' } }, 'es')).toBeNull();
        expect(renderNotification({ key: 'household_member_disputed', params: { actorName: 'Jon', personName: 'Marta Paez' } }, 'es')!.body)
            .toBe('Jon volvió a agregar a Marta Paez al hogar del adoptante, después de que alguien indicara que no vive ahí. Revisá quién tiene razón.');
        // A merge carried the person back (Task 6): said so, in every locale.
        const viaMerge = { actorName: 'Jon', personName: 'Marta Paez', hostName: 'Pedro Paez', viaMerge: '1' };
        expect(renderNotification({ key: 'household_member_disputed', params: viaMerge }, 'es')!.body)
            .toBe('Al unir perfiles, Jon volvió a dejar a Marta Paez en el hogar de Pedro Paez, después de que alguien indicara que no vive ahí. Revisá quién tiene razón.');
        expect(renderNotification({ key: 'household_member_disputed', params: viaMerge }, 'en')!.body)
            .toBe("By joining profiles, Jon put Marta Paez back in Pedro Paez's household after someone said they don't live there. Please review who is right.");
        expect(renderNotification({ key: 'household_member_disputed', params: viaMerge }, 'pt')!.body)
            .toBe('Ao unir perfis, Jon colocou de novo Marta Paez no lar de Pedro Paez, depois que alguém indicou que não mora lá. Revise quem tem razão.');
    });

    it('household_contribution: a member or a contact on one, per locale (D54)', () => {
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'member' } }, 'es'))
            .toEqual({ title: 'Alguien nuevo en el hogar', body: 'Ana agregó a alguien al hogar de Pedro Paez.' });
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', adopterName: 'Pedro Paez', what: 'contact', entryType: 'phone' } }, 'es')!.body)
            .toBe('Ana agregó un teléfono de alguien del hogar de Pedro Paez.');
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', what: 'member' } }, 'en')!.body)
            .toBe("Ana added someone to the adopter's household.");
        expect(renderNotification({ key: 'household_contribution', params: { actorName: 'Ana', what: 'sideways' } }, 'pt')).toBeNull();
    });

    it('unknown key, missing required param, non-string param or unknown code → null', () => {
        expect(renderNotification({ key: 'nope', params: {} }, 'es')).toBeNull();
        expect(renderNotification({ key: 'member_joined', params: {} }, 'en')).toBeNull();
        expect(renderNotification({ key: 'member_joined', params: { memberName: 3 } }, 'en')).toBeNull();
        expect(renderNotification({ key: 'ownership_transferred', params: { role: 'sideways', actorName: 'a', toName: 'b' } }, 'es')).toBeNull();
        expect(renderNotification({ key: 'api_access', params: { decision: 'approve' } }, 'es')).toBeNull();
        expect(renderNotification({ key: 'form_submission_owner', params: { submitterName: 'J', matchCount: 'two' } }, 'es')).toBeNull();
        expect(renderNotification({ key: 'toString', params: {} }, 'es')).toBeNull();
    });

    it('a missing optional name picks each language\'s own fallback, never a hole', () => {
        expect(renderNotification({ key: 'member_joined', params: { memberName: 'Ana' } }, 'es')!.body).toBe('Ana se unió a la organización.');
        expect(renderNotification({ key: 'member_joined', params: { memberName: 'Ana' } }, 'en')!.body).toBe('Ana joined the organization.');
        expect(renderNotification({ key: 'pii_access_revoked', params: {} }, 'pt')!.body).toBe('Seu acesso aos dados de contato de um adotante foi removido.');
    });

    it('same-name pairs: each side shows its owner and date, per locale (D31)', () => {
        const es = renderNotification({ key: 'merge_request', params: SAMPLES.merge_request }, 'es')!;
        expect(es.body).toContain("se conserva «Julieta Paz (de María, 22 oct '26)» y «Julieta Paz (de Jon, 3 sept '26)» se suma al otro");
        const en = renderNotification({ key: 'merge_request', params: SAMPLES.merge_request }, 'en')!;
        expect(en.body).toContain("“Julieta Paz (from María, Oct 22 '26)” stays");
        const pt = renderNotification({ key: 'adopter_merged_by_admin', params: SAMPLES.adopter_merged_by_admin }, 'pt')!;
        expect(pt.body).toContain("«Julieta Paz (de María, 22 out '26)»");
        // No owner, no date: just the name.
        const bare = renderNotification({ key: 'merge_request_declined', params: { byAdmin: '1', survivorName: 'A', absorbedName: '' } }, 'es')!;
        expect(bare).toEqual({ title: 'Un administrador rechazó unir dos perfiles', body: '«sin nombre» y «A» siguen como perfiles separados.' });
    });

    it('disputes (D49, D50): the admin request, the hint on a merge notice, and both outcomes', () => {
        expect(renderNotification({ key: 'merge_request', params: { requesterName: 'Jon', dispute: '1', ...sides } }, 'es')!.title)
            .toBe('Jon pide que un administrador revise dos perfiles');
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: { actorName: 'Jon', disputable: '1', ...sides } }, 'es')!.body)
            .toMatch(/¿No es la misma persona\? Avisale a un administrador desde el perfil\.$/);
        expect(renderNotification({ key: 'adopter_merged_by_rescuer', params: { actorName: 'Jon', ...sides } }, 'es')!.body).not.toMatch(/administrador/);
        expect(renderNotification({ key: 'merge_dispute_resolved', params: { outcome: 'kept', ...sides } }, 'en')!.title).toBe('An administrator kept a join');
        expect(renderNotification({ key: 'merge_dispute_resolved', params: { outcome: 'sideways', ...sides } }, 'es')).toBeNull();
    });

    it('a teammate\'s answer reads per outcome', () => {
        const p = { ...SAMPLES.merge_request_answered_by_teammate };
        expect(renderNotification({ key: 'merge_request_answered_by_teammate', params: { ...p, outcome: 'declined' } }, 'es')!.title).toBe('Ana rechazó el pedido de Jon');
        expect(renderNotification({ key: 'merge_request_answered_by_teammate', params: { ...p, outcome: 'flipped' } }, 'en')!.title).toBe("Ana accepted Jon's request");
        expect(renderNotification({ key: 'merge_request_answered_by_teammate', params: { ...p, outcome: 'maybe' } }, 'es')).toBeNull();
    });

    it('api_record maps codes per language', () => {
        expect(renderNotification({ key: 'api_record', params: SAMPLES.api_record }, 'es'))
            .toEqual({ title: 'Juana: adopción (vía Catpuccino)', body: 'Se agregó a un perfil existente. También se agregó a su perfil: email, teléfono.' });
        expect(renderNotification({ key: 'api_record', params: SAMPLES.api_record }, 'pt')!.body).toContain('e-mail, telefone');
    });
});

describe('notificationContent', () => {
    it('gives the Spanish render plus the template', () => {
        const t: NotificationTemplate = { key: 'member_joined', params: { memberName: 'Ana', orgName: 'Patitas' } };
        expect(notificationContent(t)).toEqual({ title: '👋 Nuevo miembro', body: 'Ana se unió a Patitas.', template: t });
    });
});

describe('templateFromMetadata / localizedNotification', () => {
    const stored = { title: 'Nuevo dato de contacto', body: 'Ana agregó un teléfono a Carla.' };
    const template = { key: 'contact_entry_added', params: { actorName: 'Ana', adopterName: 'Carla', entryType: 'phone' } };

    it('reads the template from a JSON string or an object', () => {
        expect(templateFromMetadata(JSON.stringify({ adopterId: 'a1', template }))).toEqual(template);
        expect(templateFromMetadata({ template })).toEqual(template);
        expect(templateFromMetadata('not json')).toBeNull();
        expect(templateFromMetadata(null)).toBeNull();
        expect(templateFromMetadata(JSON.stringify({ adopterId: 'a1' }))).toBeNull();
    });

    it('the bell renders English for an English reader', () => {
        expect(localizedNotification({ ...stored, metadata: JSON.stringify({ template }) }, 'en'))
            .toEqual({ title: 'New contact detail', body: 'Ana added a phone number to Carla.' });
    });

    it('no template, an unknown key or a broken template → the stored text', () => {
        expect(localizedNotification({ ...stored, metadata: null }, 'en')).toEqual(stored);
        expect(localizedNotification({ ...stored, metadata: JSON.stringify({ template: { key: 'gone', params: {} } }) }, 'pt')).toEqual(stored);
        expect(localizedNotification({ ...stored, metadata: JSON.stringify({ template: { key: 'contact_entry_added', params: {} } }) }, 'en')).toEqual(stored);
    });
});

describe('Spanish without a name (final review M2)', () => {
    it.each(NOTIFICATION_TEMPLATE_KEYS)('%s: never «a el» / «de el» when any one param is left out', (key) => {
        const sample = SAMPLES[key] as Record<string, string | undefined>;
        for (const drop of Object.keys(sample)) {
            const params = { ...sample, [drop]: undefined };
            const out = renderNotification({ key, params }, 'es');
            if (!out) continue; // a required param: nothing renders
            // (^|\s), not \b: JS \b treats «ú» as a boundary, so «Evalúa el» would read as «a el».
            expect(`${out.title} ${out.body}`).not.toMatch(/(^|\s)(a|de) el\b/);
        }
    });

    it('the two that had it read «al / del adoptante»', () => {
        expect(renderNotification({ key: 'contact_entry_added', params: { actorName: 'Ana', entryType: 'phone' } }, 'es')!.body).toMatch(/ al adoptante\.$/);
        expect(renderNotification({ key: 'pii_access_request', params: { requesterName: 'Ana', kind: 'contribution' } }, 'es')!.body).toContain('un dato al adoptante y');
        expect(renderNotification({ key: 'pii_access_request', params: { requesterName: 'Ana', kind: 'direct' } }, 'es')!.body).toMatch(/de contacto del adoptante\.$/);
    });
});

describe('profile identity notices (households as profiles, Task 3)', () => {
    it('profile_renamed reads like the approved notice (N2/N3)', () => {
        const es = renderNotification({ key: 'profile_renamed', params: { actorName: 'Jonathan U', fromName: 'Pedro Paez', toName: 'P. Paez' } }, 'es')!;
        expect(es.title).toBe('Jonathan U cambió el nombre de Pedro Paez a P. Paez');
        expect(es.body).toBe('El nombre anterior quedó como «Conocido/a como», así que buscar «Pedro Paez» lo sigue encontrando. Si el cambio no corresponde, deshacelo.');
        expect(renderNotification({ key: 'profile_renamed', params: { actorName: 'Ana', toName: 'Lucas' } }, 'en')!.title).toBe('Ana named a profile Lucas');
    });
    it('profile_content_added: one notice says everything one save added (Jon, 2026-11-08)', () => {
        const r = (params: Record<string, string>, l: NotificationLocale = 'es') => renderNotification({ key: 'profile_content_added', params: { actorName: 'Ana', ...params } }, l);
        expect(r({ adopterName: 'Marta Paez', records: 'adoption:4', photos: '3' }))
            .toEqual({ title: 'Nuevo registro: Marta Paez', body: 'Ana agregó un registro (Adopción, 4★) y 3 fotos a Marta Paez.' });
        expect(r({ adopterName: 'Marta Paez', records: 'adoption:4', photos: '3', address: '1' })!.body)
            .toBe('Ana agregó un registro (Adopción, 4★), 3 fotos y una dirección de entrega a Marta Paez.');
        expect(r({ adopterName: 'Marta Paez', photos: '1' }))
            .toEqual({ title: 'Nueva foto: Marta Paez', body: 'Ana agregó una foto a Marta Paez.' });
        expect(r({ adopterName: 'Marta Paez', records: 'adoption:4,follow_up' }))
            .toEqual({ title: 'Nuevos registros: Marta Paez', body: 'Ana agregó 2 registros (Adopción, 4★; Seguimiento) a Marta Paez.' });
        expect(r({ address: '1' }))
            .toEqual({ title: 'Nueva dirección de entrega', body: 'Ana agregó una dirección de entrega al adoptante.' });
        expect(r({ adopterName: 'Marta Paez', videos: '2' }))
            .toEqual({ title: 'Nuevos videos: Marta Paez', body: 'Ana agregó 2 videos a Marta Paez.' });
        expect(r({ adopterName: 'Marta Paez', records: 'returned_pet', photos: '2', videos: '1' })!.body)
            .toBe('Ana agregó un registro (Devolución), 2 fotos y un video a Marta Paez.');
        // An unknown code is not shown raw; nothing added renders nothing (the stored text shows).
        expect(r({ adopterName: 'Marta Paez', records: 'zzz' })!.body).toBe('Ana agregó un registro a Marta Paez.');
        expect(r({ adopterName: 'Marta Paez' })).toBeNull();
        expect(r({ adopterName: 'Marta Paez', records: 'adoption:4', photos: '3' }, 'en'))
            .toEqual({ title: 'New record: Marta Paez', body: 'Ana added a record (Adoption, 4★) and 3 photos to Marta Paez.' });
        expect(r({ adopterName: 'Marta Paez', records: 'adoption:4', photos: '3' }, 'pt'))
            .toEqual({ title: 'Novo registro: Marta Paez', body: 'Ana adicionou um registro (Adoção, 4★) e 3 fotos a Marta Paez.' });
        expect(r({ photos: '1' }, 'en')!.body).toBe('Ana added a photo to the adopter.');
        expect(r({ address: '1' }, 'pt')!.body).toBe('Ana adicionou um endereço de entrega ao adotante.');
    });
});

describe('api_limit_reached — the admins\' daily-limit notice', () => {
    const base = { keyName: 'Catpuccino adopciones', ownerEmail: 'dev@example.com', limit: '1000' };
    it('says which limit, with the number in the reader\'s format, and the reset in UTC and Argentina time', () => {
        const es = renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'exact' } }, 'es');
        expect(es?.title).toBe('«Catpuccino adopciones» llegó a su límite diario de la API');
        expect(es?.body).toContain('1.000 búsquedas exactas');
        expect(es?.body).toContain('00:00 UTC (21:00 en Argentina)');
        expect(es?.body).toContain('dev@example.com');
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'fuzzy' } }, 'en')?.body).toContain('1,000 approximate searches');
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'calls' } }, 'pt')?.body).toContain('1.000 chamadas');
    });
    it('only the call ceiling says every call is refused', () => {
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'exact' } }, 'es')?.body).not.toContain('toda llamada');
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'calls' } }, 'es')?.body).toContain('toda llamada');
    });
    it('an unknown kind or a non-number limit does not render', () => {
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'other' } }, 'es')).toBeNull();
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'exact', limit: 'lots' } }, 'es')).toBeNull();
    });
});

describe('api_limit_reached — the key owner\'s copy', () => {
    const base = { keyName: 'Catpuccino adopciones', ownerEmail: 'dev@example.com', limit: '1000', audience: 'owner' };
    it('speaks to the owner: their key, what to do, no admin screen, no owner address', () => {
        const es = renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'exact' } }, 'es');
        expect(es?.title).toBe('Tu clave «Catpuccino adopciones» llegó a su límite diario');
        expect(es?.body).toContain('volvé a enviarlas después de esa hora');
        expect(es?.body).toContain('Retry-After');
        expect(es?.body).not.toContain('Admin → API');
        expect(es?.body).not.toContain('dev@example.com');
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'calls' } }, 'en')?.body).toContain('does not retry without stopping');
        expect(renderNotification({ key: 'api_limit_reached', params: { ...base, kind: 'fuzzy' } }, 'pt')?.title).toBe('Sua chave “Catpuccino adopciones” atingiu o limite diário');
    });
});
