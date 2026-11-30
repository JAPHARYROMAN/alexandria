# ALEXANDRIA — Document III: Master Implementation Specification

Edition I | Source: Magnum Opus Edition III | Proposed baseline, not a verified repository audit.

## Execution contract

Document II governs all implementation. The following chapter-level requirements preserve source text and proposed acceptance gates. Each numbered paragraph is a traceable requirement or design constraint; descriptive and conditional language remains conditional. Before implementation, assign atomic child IDs, dependencies, owner, concrete test fixtures and measurable thresholds. Do not claim any requirement is implemented until verified.

## Release gates

G1: genuine discovery, library, search, reader, contribution, accessibility and rights controls. G2: evidence, graph, intelligence and temporal exploration. G3: collaboration, institutions and distribution. G4: federation, volunteer compute and resilient preservation. Chapter generation labels below are inherited from the whitepaper; resolve dependency conflicts through ADRs.

## Common acceptance contract

For every applicable requirement: test a successful real workflow, negative permissions, malformed inputs, persistence/restart, integration, failure recovery and observability. Record actual commands, fixtures, results and source provenance. Define quantitative performance budgets before testing; no invented benchmarks.

## Ledger schema

`id, source, requirement, generation, dependencies, owner, implementation_paths, acceptance, test_ids, evidence, maturity, status, blockers, decision_refs`

All initial statuses are UNASSESSED (not a claim that implementation is absent).

### AX-001 — The collective intellectual memory of humanity

Source: CHAPTER 001  /  FOUNDING DOCTRINE  /  G1–G4. Status: UNASSESSED.

**AX-001.01 — Source requirement / design constraint:** The central ambition of Alexandria is to construct an enduring environment in which the intellectual inheritance of civilization can be discovered, preserved, examined, connected and transmitted. Its unit of success is not the downloaded file, the generated answer or the registered account. It is a human being who can encounter a meaningful intellectual work, establish where it came from, understand its context and retain or share it lawfully. Over generations, the accumulated network of works, claims, records, experiences and relationships should become more useful than any one collection alone.

**AX-001.02 — Source requirement / design constraint:** This ambition is intentionally broader than an educational website. A public archive must serve a child discovering astronomy, a historian comparing manuscripts, a technician examining an obsolete machine, a community preserving its language and a scientist locating a dataset. None should be required to navigate an entirely different system to understand the intellectual relationships among these resources. The project must accommodate curiosity without demanding academic credentials; rigorous research without requiring all participants to agree; and practical experience without treating formal publication as the only legitimate form of contribution.

**AX-001.03 — Source requirement / design constraint:** A Civilizational Knowledge Operating System is a metaphor for a common substrate: a catalogue, a discovery layer, a preservation layer, a set of intelligible interfaces and a public protocol. It is not a general-purpose operating system, a claim to contain all human knowledge or a replacement for the open web. Alexandria should create durable bridges among sources while leaving independent institutions in control of their own holdings. Its initial implementation can be small, centrally operated and technically modest while still embodying that architecture.

**AX-001.04 — Source requirement / design constraint:** The founding distinction is between the mission and its proposed means. Universal discovery, free access to authorized public records, intellectual plurality, provenance and responsible preservation are foundational. An immersive interface, a volunteer network and AI-mediated research are means whose value must be demonstrated. A future maintainer must be able to remove a failed technology without abandoning the mission.

**Reference scenario:** Illustrative case.  A reader follows a reference in a public-domain book to an external manuscript catalogue, retrieves a permitted digital edition, sees an uncertainty label on a disputed interpretation and saves a research collection. This single journey demonstrates the coherence of the mission.

**Acceptance gate:** Proposed acceptance gate.  A working public experience must connect discovery to an actual readable or externally accessible source; provenance and access status are visible. Success is not declared from index counts alone. Record reproducible evidence and independent review under Document II.

### AX-002 — The Great Library as historical symbol and modern mandate

Source: CHAPTER 002  /  FOUNDING DOCTRINE  /  G1. Status: UNASSESSED.

**AX-002.01 — Source requirement / design constraint:** The ancient library supplies an evocative name and intellectual aspiration, not a precise historical blueprint. The proposed reincarnation is metaphorical. We do not claim that the ancient institution contained every work, that its collection vanished in a single event or that a modern application could reverse that historical loss. A responsible founding narrative must itself demonstrate the evidentiary integrity Alexandria seeks to champion.

**AX-002.02 — Source requirement / design constraint:** There are several meanings to the symbol. Literally, it is a collection and place of inquiry; historically, a reminder of the fragility of intellectual institutions; philosophically, an aspiration to pursue understanding beyond one's own community; scientifically, a commitment to examining evidence; culturally, the preservation of the many ways people understand the world; generationally, the transmission of records beyond the lives of their creators. Conspiratorial interpretations of lost libraries may be documented as claims and cultural phenomena, not as established historical facts. Hypothetical reconstructions belong to the imagination, clearly distinguished from authenticated records.

**AX-002.03 — Source requirement / design constraint:** The modern library differs from its historical inspiration in distribution. A single magnificent building would be a vulnerable point of failure. Alexandria should allow independent sources, languages, legal jurisdictions, mirrors and institutions to participate. The digital equivalent of preservation is not merely keeping copies; it includes maintaining formats, metadata, documentation, checksums, access paths and people capable of interpreting them.

**Reference scenario:** Illustrative case.  A page on the Great Library includes scholarly sources, a historical timeline with uncertain dates, a labeled imaginative reconstruction, and the different evidentiary statuses of destruction narratives. No image is represented as a surviving photograph of antiquity.

**Acceptance gate:** Proposed acceptance gate.  Historical features distinguish documented sources, interpretations and reconstructions. The origin story cannot make stronger factual claims than its evidence permits. Record reproducible evidence and independent review under Document II.

### AX-003 — Fragmentation, impermanence and barriers

Source: CHAPTER 003  /  FOUNDING DOCTRINE  /  G1. Status: UNASSESSED.

**AX-003.01 — Source requirement / design constraint:** The internet has made information abundant but does not automatically make it durable, discoverable or intelligible. A search result can lead to a dead page. The same intellectual work may appear under inconsistent titles, languages and editions. A dataset may be published without a usable description. A valuable oral tradition may never reach a searchable medium. Academic work can be obscured by paywalls or jargon. These problems require separate remedies rather than a larger indiscriminate crawl.

**AX-003.02 — Source requirement / design constraint:** Alexandria's value lies in mediating these fractures. It should build records that connect the identity of a work to its manifestations, sources, rights and relationships. When a source disappears, the catalogue can retain a record of its existence, a last observed date, citations and an authorized archived copy where one exists. Where a work is inaccessible, an honest bibliographic record is preferable to inventing a replacement or implying free full text. Where a language is underrepresented, source discovery should deliberately seek legitimate local institutions and community-controlled collections.

**AX-003.03 — Source requirement / design constraint:** Impermanence also affects software. A proprietary database, paid API or embedding service can disappear. The system should preserve original files, open export formats, durable identifiers and documented contracts so that the intellectual record does not become trapped inside one application. The most important backup is one that a successor can actually restore and interpret.

**Reference scenario:** Illustrative case.  An open research repository closes. Alexandria preserves the permitted metadata and previously authorized snapshot, marks the dead source, identifies alternative legitimate copies and leaves the original provenance intact.

**Acceptance gate:** Proposed acceptance gate.  A source outage and provider outage test show that already authorized records remain intelligible and searchable; external-only results correctly indicate their availability. Record reproducible evidence and independent review under Document II.

### AX-004 — The six foundational capabilities

Source: CHAPTER 004  /  PRODUCT DEFINITION  /  G1–G4. Status: UNASSESSED.

**AX-004.01 — Source requirement / design constraint:** The Universal Library preserves authorized materials and supports readable access. Universal Search discovers relevant information from within and beyond the library. The Discovery Engine autonomously finds new intellectual works, validates and synchronizes their identities and rights. The Preservation Engine maintains trustworthy originals and recoverable representations. Knowledge Intelligence connects works, concepts, claims and evidence. The Human Contribution Network and Media Centre enable people and institutions to create, contextualize and transmit knowledge in multiple forms.

**AX-004.02 — Source requirement / design constraint:** These responsibilities overlap but must not be collapsed. Search handles a user's immediate request; autonomous discovery handles acquisition over time. The library may hold one million authorized files while a federated catalogue can find many more works without storing them. Intelligence derives relationships and explanations from source material but must never silently overwrite it. Contribution adds human observations and works, not just comments on automatically acquired data.

**AX-004.03 — Source requirement / design constraint:** The platform should present a unified experience above these systems. A single item page can show authorized reading, external access, editions, source information, related concepts, citations, translations and discussion. Services behind that page remain independently replaceable. One work identifier follows a record through discovery, library, graph, reader, sharing and research. That architectural consistency is the basis for future capabilities rather than an accumulation of incompatible feature silos.

**Reference scenario:** Illustrative case.  A university feeds bibliographic records into ADE; some works permit acquisition, others link externally. A user finds both through Search and compares their claims with citations through Intelligence.

**Acceptance gate:** Proposed acceptance gate.  All public surfaces refer to a common work and source model; duplicate service-specific copies cannot create contradictory ownership or rights states. Record reproducible evidence and independent review under Document II.

### AX-005 — From a universal library to a global knowledge network

Source: CHAPTER 005  /  STRATEGIC DIRECTION  /  G1–G4. Status: UNASSESSED.

**AX-005.01 — Source requirement / design constraint:** Three levels describe the project's trajectory. The first is a universal digital library, a coherent collection of authorized resources with excellent access. The second is a universal knowledge network linking independent institutions and open sources, discoverable even when works live elsewhere. The third is an intellectual environment for collective inquiry, contextual understanding, preservation and the creation of new works. These levels are not mutually exclusive. The first is the demonstrable foundation on which the others depend.

**AX-005.02 — Source requirement / design constraint:** A practical distinction from existing services is the composition of capabilities, not a claim that nobody has implemented any individual feature. Search engines focus on discovery; digital archives on preservation; collaborative encyclopedias on synthesized articles; research indexes on scholarly materials; video services on media distribution; language models on assistance. Alexandria should complement them through permitted integrations. Existing institutions are partners and potential sources, not resources to be copied without permission or competitors to be displaced by rhetoric.

**AX-005.03 — Source requirement / design constraint:** A unified workflow should become the differentiator: start with a question, discover works, read or listen, trace claims, compare perspectives, build an annotated collection and share a verifiable reference. A user need not be aware of the difference between lexical retrieval, institutional API querying and local metadata indexing unless that distinction matters to their trust or access.

**Reference scenario:** Illustrative case.  Searching a topic retrieves a public repository record, an open book, a permitted video and a historical collection. One filter separates primary sources from introductions and another separates local copies from external sources.

**Acceptance gate:** Proposed acceptance gate.  The first cohort tests the complete cross-source journey with actual sources, not just a polished mockup. Subsequent federation must improve coverage or resilience measurably. Record reproducible evidence and independent review under Document II.

### AX-006 — Intellectual freedom and intellectual humility

Source: CHAPTER 006  /  FOUNDING DOCTRINE  /  G1–G4. Status: UNASSESSED.

**AX-006.01 — Source requirement / design constraint:** Alexandria must not conflate the existence of a claim with its truth. Preserving the record of an abandoned theory can teach readers how scientific understanding changed. A religious text is evidence of a tradition and may express beliefs that cannot be assessed as an empirical experiment. A first-person account is evidence of what a person reports, not automatic proof of every event described. The system should encourage inquiry and make evidence accessible without appointing itself the ultimate arbiter of all human questions.

**AX-006.02 — Source requirement / design constraint:** Plurality is not an instruction to give equal prominence to every assertion. The presentation of claims should reflect the quality, independence and relevance of supporting evidence. In an empirical dispute, authoritative reviews and well-conducted studies may warrant substantially more weight than unsupported allegations. Philosophical disagreements may require a different mode of reasoning. Historical disputes require source criticism, attention to context and explicit uncertainty. A single numeric credibility score would erase these differences.

**AX-006.03 — Source requirement / design constraint:** The founding constitution should protect both access and correction. Users should be able to investigate significant minority views, ask questions, challenge labels and identify omitted evidence. They should also be protected against exposure of private information, harassment, unlawful distribution and deceptive presentation. A moderation decision must state what is being restricted and why, with a process for review where appropriate.

**Reference scenario:** Illustrative case.  A historically significant but refuted scientific work is retained with its original text, provenance, contemporary reception and links to the evidence that led to its rejection. Search snippets do not present the refuted claim as current fact.

**Acceptance gate:** Proposed acceptance gate.  Test cases verify that preservation, visibility, evidence status and recommendation eligibility are separate fields and that changing one does not silently change the others. Record reproducible evidence and independent review under Document II.

### AX-007 — A constitution that can outlive its founder

Source: CHAPTER 007  /  FOUNDING DOCTRINE  /  G1–G4. Status: UNASSESSED.

**AX-007.01 — Source requirement / design constraint:** Alexandria is proposed as an open-source, decentralized-in-direction project with central strategic and operational control initially. The founder may decide the early roadmap, infrastructure and product identity. That arrangement should be acknowledged rather than disguising a central service as a fully decentralized network. Independent custodians are not an initial prerequisite. A transparent path toward wider participation and continuity is an eventual objective, subject to demonstrated sustainability and community consultation.

**AX-007.02 — Source requirement / design constraint:** The constitution should state the enduring obligations: universality of consideration, media neutrality, temporal continuity, intellectual plurality, evidentiary integrity, accessibility, privacy, lawful preservation, openness of interfaces and succession planning. These are stronger than a list of features. Product choices must be evaluated against them, and amendments should be recorded with rationale and effective dates. Governance must separate decisions about source access, content moderation, factual correction, resource allocation and technical operations.

**AX-007.03 — Source requirement / design constraint:** A successor organization should be able to take over lawful stewardship of public records without inheriting private user data unnecessarily. Open specifications, documented restoration procedures and permitted exports reduce dependence on personal knowledge or access to a single vendor account. A published policy for independent mirrors and withdrawal obligations should exist before replication across parties with differing legal responsibilities.

**Reference scenario:** Illustrative case.  A disputed policy change is published with its proposed text, justification, affected users, feedback period, decision and appeal route. Historical policy versions remain accessible.

**Acceptance gate:** Proposed acceptance gate.  A constitution, authority matrix, policy version log and succession/restore drill are reviewed before any claim of institutional independence. Record reproducible evidence and independent review under Document II.

### AX-008 — Principles translated into product decisions

Source: CHAPTER 008  /  FOUNDING DOCTRINE  /  G1. Status: UNASSESSED.

**AX-008.01 — Source requirement / design constraint:** A high-level principle has little value if engineering cannot apply it. For every major decision, teams should record the goal, proposed behavior, risks, alternatives, measurable acceptance conditions and decision owner. The following tensions recur throughout the project: universal scope versus bounded crawl budgets; access versus copyright and privacy; anonymity versus abuse prevention; personalization versus intellectual diversity; archival integrity versus lawful withdrawal; low-cost hosting versus reliable performance. No one interface or technology resolves all of them.

**AX-008.02 — Source requirement / design constraint:** In early development, the scope should favor user-visible source journeys over breadth metrics. A catalogue of a few thousand diverse, legally accessible works can test the system better than millions of broken metadata rows. Good outcomes include an explicit distinction between an external source and a local copy, fast retrieval on a modest device, accurate attribution and a working contribution path. A small foundation that can be audited and extended is more valuable than a superficial demonstration of every future subsystem.

**AX-008.03 — Source requirement / design constraint:** Requirements should be categorized as foundational, phase-gated or experimental. Foundational behavior includes respecting source permissions, accurate provenance, usable results, preservation integrity and accessibility. Phase-gated capabilities include claim-level relationships, distributed computation and institution federation. Experimental concepts include immersive simulations, advanced autonomous research and speculative discovery. Failure of an experiment must not undermine the core.

**Reference scenario:** Illustrative case.  A proposed feature automatically translates and rewrites an entire copyrighted publication. The rights engine permits only specific transformations, the reader preserves the original and the UI labels any generated rendition.

**Acceptance gate:** Proposed acceptance gate.  A release checklist maps foundational principles to tests and explicitly lists any unresolved decisions or prohibited shortcuts. Record reproducible evidence and independent review under Document II.

## The nature, scope and worthiness of knowledge

### AX-009 — What Alexandria means by knowledge

Source: CHAPTER 009  /  FOUNDING DOCTRINE  /  G1. Status: UNASSESSED.

**AX-009.01 — Source requirement / design constraint:** Classical epistemology often distinguishes knowledge from mere belief, with justified true belief serving as an influential but contested starting point. Alexandria requires an operational definition that does not confuse this philosophical question with the scope of an archive. Knowledge in the broad archival sense encompasses the recorded, expressed, observed, experienced, reasoned, imagined or transmitted intellectual inheritance of humanity concerning existence, reality, nature, civilization, consciousness and possibility. A record of a false belief is not thereby true knowledge about the world; it can still be valuable knowledge about what people believed and why.

**AX-009.02 — Source requirement / design constraint:** For implementation, distinguish three layers: the original expression or artifact, the assertions or concepts it contains, and the assessed status of those assertions. A photograph may record a scene without explaining it. A research paper may include both measurements and a contested causal conclusion. A novel is a creative work rather than an empirical report. A record of an oral tradition may combine history, spiritual meaning and experience; the community's interpretation should not be discarded simply because an outside classifier cannot evaluate it with an empirical method.

**AX-009.03 — Source requirement / design constraint:** Knowledge worthiness is thus a judgment about intellectual or documentary value. Epistemic status is a judgment about the nature and support of a particular statement. Rights and safety govern which uses are allowed. These are separate axes. Alexandria must retain original expressions and support reclassification as new evidence emerges.

**Reference scenario:** Illustrative case.  A manuscript describes a cosmological belief. It is admitted as a cultural and historical artifact, while its assertions about physical astronomy are not represented as established empirical findings.

**Acceptance gate:** Proposed acceptance gate.  The admission model supports documented belief, observation, hypothesis, fiction, evidence, question and established claim without forcing them into one binary truth field. Record reproducible evidence and independent review under Document II.

### AX-010 — Data, information, understanding and wisdom

Source: CHAPTER 010  /  KNOWLEDGE MODEL  /  G1. Status: UNASSESSED.

**AX-010.01 — Source requirement / design constraint:** The data–information–knowledge–understanding–wisdom hierarchy is a useful educational model, not a universal philosophical law. Data are observations or records, information contextualizes them, knowledge organizes meaningful findings, understanding explains relationships and wisdom concerns judgment or application. In real research these layers interact: a theory prompts new measurements, a dataset changes an interpretation and a practical decision reveals further questions. Alexandria should not rank all materials according to a single pyramid of importance.

**AX-010.02 — Source requirement / design constraint:** A collection may include temperature readings with timestamps and calibration metadata; an article analyzing trends; a scientific work explaining atmospheric processes; a policy discussion weighing possible responses. A reader should be able to navigate from the interpretation back to the underlying dataset and methodology, and onward to applications. This allows transparent investigation rather than passive consumption of summaries.

**AX-010.03 — Source requirement / design constraint:** The system should retain units, sampling methods, version and uncertainty alongside raw data where available. Derivations need citations to the input records and clear transformation descriptions. A summary is a derivative and cannot replace a source. A recommendation involves values, constraints and judgment, so it must not masquerade as a measured finding. This is especially important where a resource relates to medicine, finance, public policy or other consequential choices.

**Reference scenario:** Illustrative case.  A user reads about rainfall trends, opens the data catalogue, inspects the date range and measurement units and distinguishes observations from a projection used in a planning article.

**Acceptance gate:** Proposed acceptance gate.  Dataset pages show file provenance and schema; analyses link back to the dataset version; generated explanations identify their source and uncertainty. Record reproducible evidence and independent review under Document II.

### AX-011 — Empirical, rational and theoretical knowledge

Source: CHAPTER 011  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-011.01 — Source requirement / design constraint:** Empirical inquiry uses observation, measurement and experimentation; rational inquiry uses reasoning, deduction and formal proof; theoretical inquiry develops explanatory structures. These categories overlap. A physical theory may be mathematically elegant yet require empirical tests. A mathematical theorem is evaluated through proof rather than repeated physical experiments. Alexandria should not apply the same evidentiary rubric indiscriminately to every discipline.

**AX-011.02 — Source requirement / design constraint:** For an empirical work, useful metadata include research question, methods, sample or instruments where available, measured variables, dates, units, datasets, results, limitations and reproducibility material. For a rational work, premises, definitions, theorem statements, proof locations and logical dependencies are relevant. For theoretical works, distinguish explanatory scope, assumptions, predictions, tests and competing formulations. Claims about the real world should be distinguishable from mathematical consequences of assumptions.

**AX-011.03 — Source requirement / design constraint:** The search interface should allow discipline-appropriate filters. A reader looking for an original proof needs exact notation and version; a scientist looking for a replication needs links to methodology and datasets. Alexandria's Evidence Engine should support formal proof, direct measurements, reviews, expert interpretations and historical testimony as different evidence types, not interchangeable votes.

**Reference scenario:** Illustrative case.  A mathematical model predicts a phenomenon. The record distinguishes its proof under assumptions from experimental evidence that the model describes nature.

**Acceptance gate:** Proposed acceptance gate.  A test corpus includes a theorem, an experiment and a theoretical preprint; each receives the appropriate metadata and interpretation without claiming that publication alone verifies it. Record reproducible evidence and independent review under Document II.

### AX-012 — Historical, documentary and cultural knowledge

Source: CHAPTER 012  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-012.01 — Source requirement / design constraint:** Historical knowledge arises from the careful interpretation of records, material objects, testimony and contexts. Cultural knowledge includes language, traditions, customary practices, creative works and collective memories. Alexandria should accommodate many kinds of record, from government documents and letters to photographs, oral histories and objects. Historical value does not depend exclusively on an academic author or on an item being old; ordinary documents may later become crucial evidence of social conditions.

**AX-012.02 — Source requirement / design constraint:** A historical record requires multiple dates: the period it describes, the date it was created, the date of a copy or transcription and the date Alexandria observed it. Distinguish original records from translations, later interpretations and reconstructed artifacts. A scan of a manuscript has provenance distinct from the underlying work. Its authenticity and the accuracy of statements in the manuscript are separate judgments.

**AX-012.03 — Source requirement / design constraint:** Cultural stewardship must be considered alongside formal copyright. Some records are not appropriate for public circulation merely because an individual can upload them. Indigenous communities and other groups may have rules for who may access, contextualize or interpret particular material. The contribution flow should support consent, source attribution, community restrictions, withdrawal processes and uncertainty rather than forcing all cultural records into unrestricted publication.

**Reference scenario:** Illustrative case.  A local community contributes a recording of a traditional practice. The work is catalogued with community-approved description, language, consent scope and access conditions; a public summary may be available even if the full recording is restricted.

**Acceptance gate:** Proposed acceptance gate.  Historical items retain date granularity and source context. A restricted cultural record cannot be published or mirrored by a downstream service merely because metadata exists. Record reproducible evidence and independent review under Document II.

### AX-013 — Experiential, procedural and tacit knowledge

Source: CHAPTER 013  /  KNOWLEDGE TAXONOMY  /  G1–G3. Status: UNASSESSED.

**AX-013.01 — Source requirement / design constraint:** A great deal of human understanding is acquired through practice rather than formal study. An experienced mechanic diagnoses a sound, a farmer recognizes local weather patterns, a craftsman feels how material responds to a tool and a musician knows a performance technique that is difficult to express in text. These are valuable contributions to intellectual inheritance, but the recording of an experience is not automatic verification of general claims derived from it.

**AX-013.02 — Source requirement / design constraint:** Alexandria should make contribution possible in a form suited to the contributor: narrated video, interview, illustrated procedure, oral recording, annotated photograph, structured note or full technical manual. Practical records should describe context, materials, conditions, prerequisites, limits and whether outcomes were independently observed. Where safety or professional standards are relevant, explain that a demonstration is not a license to perform high-risk activity without appropriate training.

**AX-013.03 — Source requirement / design constraint:** The Media Centre can support time-coded chapters, optional transcriptions, translations and diagrams. A contributor should be able to revise a description without rewriting the original recording. Researchers can cite specific intervals and add contextual annotations. The system must protect private information, consent, trade secrets and the rights of people shown in recordings. Recognition should reward usefulness and provenance rather than simply volume of uploads.

**Reference scenario:** Illustrative case.  A retired engineer records how an obsolete machine was maintained, using authorized materials and diagrams. The work links to manuals, a historical context and later updates; uncertain recollections are labeled.

**Acceptance gate:** Proposed acceptance gate.  An original recording is accessible within permissions, a transcript is marked as machine- or human-produced, and the contributor can correct metadata without destroying archival lineage. Record reproducible evidence and independent review under Document II.

### AX-014 — Philosophy, religion, mythology and belief

Source: CHAPTER 014  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-014.01 — Source requirement / design constraint:** Alexandria's scope explicitly includes philosophical, religious and mythological traditions. These domains preserve arguments about reality and meaning, sacred texts, commentary, spiritual practices, histories of institutions and cultural narratives. Inclusion must not require the platform or reader to affirm a belief, and a theological interpretation should not be treated as a scientific hypothesis unless it actually makes testable empirical claims.

**AX-014.02 — Source requirement / design constraint:** A meaningful record separates the original text or tradition, the translation, the attributed commentary and historical scholarship. A philosophical argument may be evaluated by its premises and logical structure rather than popularity. Different religious communities may have distinct interpretations; their own terminology and source context should remain visible. Search should support historical provenance, textual variants, languages, author or school, and the distinction between a primary text and commentary.

**AX-014.03 — Source requirement / design constraint:** A sensitive topic page should not blend traditions into a single generalized claim. It should allow exploration of viewpoints and historical context while making clear what is a belief, scholarly interpretation, documented event or empirical finding. Avoid sensational headlines and false equivalence. Moderation focuses on behavior, safety, privacy and legality, not conformity to one worldview.

**Reference scenario:** Illustrative case.  A user researching creation narratives receives a collection of primary religious texts, scholarly studies of mythology, and a separate section on contemporary scientific cosmology. Different kinds of questions and evidence are explicitly distinguished.

**Acceptance gate:** Proposed acceptance gate.  A pluralism evaluation uses translations, primary texts and conflicting commentaries; retrieval does not silently privilege one tradition or present metaphysical beliefs as scientific consensus. Record reproducible evidence and independent review under Document II.

### AX-015 — Hypotheses, speculation and creative imagination

Source: CHAPTER 015  /  KNOWLEDGE TAXONOMY  /  G1–G3. Status: UNASSESSED.

**AX-015.01 — Source requirement / design constraint:** Humanity's intellectual inheritance includes imaginative works, predictions, conceptual inventions and speculative arguments. A science-fiction novel may influence technological imagination without being a forecast. An engineering concept can be theoretically plausible but untested. A prediction can be assessed later against observable outcomes. A philosophical thought experiment may illuminate a problem without requiring physical feasibility. These materials should have a home in Alexandria with explicit context.

**AX-015.02 — Source requirement / design constraint:** The Observatory of the Future and the Repository of the Unknown should connect speculative works to relevant existing knowledge, assumptions, dates and open questions. Preserve the version of a prediction made at a particular time rather than allowing hindsight to erase failures. Distinguish the author-provided confidence, the evidence cited and any subsequent assessment. For creative works, label fiction, art or reconstruction and preserve authorship and rights.

**AX-015.03 — Source requirement / design constraint:** The interface should not recommend speculation because it is sensational or claim to know the future. It can offer a meaningful intellectual path from an imagined technology to current research, engineering constraints and competing possibilities. The user chooses whether to explore speculative or established material, and search filtering exposes that difference.

**Reference scenario:** Illustrative case.  A concept paper describes a possible future energy system. Alexandria records its date, underlying physical assumptions, relevant published research, unresolved technical questions and any later milestones without describing it as an operational invention.

**Acceptance gate:** Proposed acceptance gate.  Future-oriented records are discoverable by topic while clearly distinguishable from current evidence and verified developments; prediction versions are immutable except for authorized corrections. Record reproducible evidence and independent review under Document II.

### AX-016 — The epistemological spectrum and change over time

Source: CHAPTER 016  /  KNOWLEDGE MODEL  /  G1–G2. Status: UNASSESSED.

**AX-016.01 — Source requirement / design constraint:** The proposed framework represents established, emerging, disputed, unverified, believed, refuted, obsolete, forgotten, lost, hypothetical, speculative and unknown material. These terms are not necessarily a single sequence. A work can be both historical and refuted; a claim may be unverified while the artifact containing it has verified provenance. Forgotten or lost describes availability or attention rather than truth. The model must use several independent fields instead of forcing a single all-purpose label.

**AX-016.02 — Source requirement / design constraint:** For claims, store type, scope, evidence assessment, reviewer or machine origin, assessment date, rationale, citations and confidence limitations. For works, store publication type, source verification, edition, access and preservation status. For concepts or questions, track the state of inquiry and relationships. A change in scientific consensus should update an assessment and preserve its earlier version. Historical views must be capable of showing the labels and evidence available at a selected time.

**AX-016.03 — Source requirement / design constraint:** A user-facing explanation should avoid misleading absolute labels. For example, "refuted in this context, based on the following evidence" is more informative than "false" without justification. An unpublished claim may lack evidence rather than be demonstrably false. Philosophical and religious beliefs should be contextualized according to the kind of claim they make. High-impact disputed records may require qualified review before recommendation.

**Reference scenario:** Illustrative case.  A preliminary claim is published, supported by several studies, later challenged by a replication, then revised. The original versions, evidence links and assessments remain visible.

**Acceptance gate:** Proposed acceptance gate.  Status changes have an audit trail; a test verifies that archival state, access status and epistemic assessment are not overwritten by a single classifier. Record reproducible evidence and independent review under Document II.

### AX-017 — Universal taxonomy: nature and the universe

Source: CHAPTER 017  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-017.01 — Source requirement / design constraint:** The first broad family of domains covers existence and the cosmos; formal and fundamental sciences; life and biological existence; mind and consciousness; Earth and the natural world. Example subjects range from cosmology, astronomy, matter, energy and time to mathematics, logic, statistics, physics, chemistry, biology, genetics, evolution, medicine, ecology, geology, oceans and climate. Consciousness, perception, dreams, cognition, memory and intelligence require links among neuroscience, psychology and philosophy.

**AX-017.02 — Source requirement / design constraint:** A taxonomy is not a rigid tree. A work may belong to several domains and the correct classification may depend on its methodology and intended use. A mathematical model of climate belongs to formal sciences and Earth sciences. A study of memory might connect neuroscience and computing. A primary classification can support navigation, but multiple concepts, tags and typed graph relationships should express the richer intellectual structure. Stable identifiers are more important than the initial wording of categories.

**AX-017.03 — Source requirement / design constraint:** A cross-language taxonomy should retain synonyms and terms in original languages. When an unfamiliar local knowledge system does not map cleanly to a conventional category, preserve its original terminology and allow human review. Automatic category suggestions are editable and should never be the sole criterion for acquisition worthiness. The domain framework can grow as scientific fields evolve.

**Reference scenario:** Illustrative case.  A work on planetary habitability is categorized under astronomy, Earth science and biology with related concepts for atmosphere, energy and evolution. Users can reach it from any of those routes.

**Acceptance gate:** Proposed acceptance gate.  Search and browse correctly retrieve cross-listed works; category revisions preserve historical identifiers and links. Record reproducible evidence and independent review under Document II.

### AX-018 — Universal taxonomy: civilization, ideas and society

Source: CHAPTER 018  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-018.01 — Source requirement / design constraint:** The second family includes History and Civilizations; Philosophy and Human Thought; Religion, Spirituality and Mythology; Politics, Law and Governance; Economics and Human Enterprise; Culture, Language and Society; Arts and Creative Expression. Their content includes prehistory, archaeology, migration, societies and empires, ethics, epistemology, political thought, sacred literature, legislation, diplomacy, monetary systems, commerce, anthropology, languages, literature, music, cinema and design.

**AX-018.02 — Source requirement / design constraint:** These domains are particularly dependent on cultural context, geography, language and competing interpretations. Alexandria should not reduce a civilization to a list of rulers or major wars, nor equate political visibility with intellectual importance. Local archives, independent scholars, ordinary experiences, indigenous knowledge and artistic works should be discoverable alongside institutional histories. Chronological and regional navigation should account for uncertainty, changes in names and historical boundaries without treating modern territorial categories as timeless facts.

**AX-018.03 — Source requirement / design constraint:** Separate catalogued subject from the source's viewpoint and evidentiary status. A work advocating an ideology is a source about that ideology, not an endorsement by Alexandria. A legal text has jurisdiction, effective dates and versions. An economic claim may have methodological assumptions and data limitations. An art object has cultural context, creators, rights and representation history.

**Reference scenario:** Illustrative case.  A collection on the history of money connects archaeological artifacts, historical texts, economic theory, legal documents and oral histories, without treating their evidentiary roles as interchangeable.

**Acceptance gate:** Proposed acceptance gate.  A diverse pilot corpus includes sources across regions and traditions, allows multilingual names and avoids a popularity-only ranking system. Record reproducible evidence and independent review under Document II.

### AX-019 — Universal taxonomy: invention, survival, mysteries and futures

Source: CHAPTER 019  /  KNOWLEDGE TAXONOMY  /  G1. Status: UNASSESSED.

**AX-019.01 — Source requirement / design constraint:** The remaining broad domains include Technology and Engineering; Agriculture and Human Survival; Mysteries and Unconventional Knowledge; and Futures and Possibilities. Technology spans computing, AI, energy, construction, machines, transportation and industrial systems. Survival encompasses food production, water management, nutrition, farming and sustainable living. The unconventional domain records disputed narratives, unexplained observations and inquiries into unusual phenomena. Futures records predictions, speculative technologies and possible societies.

**AX-019.02 — Source requirement / design constraint:** Do not isolate these domains as intellectual islands. An invention has a lineage of related mathematical and physical principles, materials, economic conditions and historical contributors. A traditional farming technique may connect ecology, geography and experiential knowledge. A mystery may belong to history, astronomy or psychology; the unconventional label is contextual and not a grant of credibility. The future domain is cross-cutting because every discipline can generate possible future developments.

**AX-019.03 — Source requirement / design constraint:** Acquisition priorities should consider the value and rarity of the record, not simply whether its subject is fashionable. Technical works require version, license and safety review; historical techniques may have changed due to improved evidence or standards. Speculation must be differentiated from demonstrations and operational technology. The underlying taxonomy should allow experimental subdomains and maintain stable IDs as they are renamed.

**Reference scenario:** Illustrative case.  A search for forgotten technologies brings up historic patents, museum artifacts, authenticated manuals, reconstructions and speculative interpretations in separate groups with clear provenance.

**Acceptance gate:** Proposed acceptance gate.  Topic pages expose evidence status and media/rights filters; a speculative artifact cannot accidentally appear as a verified present-day technology. Record reproducible evidence and independent review under Document II.

### AX-020 — Time: the far ancient, historical, contemporary and possible

Source: CHAPTER 020  /  KNOWLEDGE TAXONOMY  /  G1–G2. Status: UNASSESSED.

**AX-020.01 — Source requirement / design constraint:** Alexandria must operate across temporal dimensions rather than rewarding only recency. Prehistoric records relate to human origins and archaeological evidence; far ancient resources include early civilizations, manuscripts and traditions; historical works describe societies and intellectual movements; modern works document scientific and industrial revolutions; contemporary material records present inquiry; emerging material reflects research and developing technologies; future material describes predictions or speculative scenarios. Mathematics and logic may be considered atemporal in content even though specific proofs and publications have dates.

**AX-020.02 — Source requirement / design constraint:** These periods are navigational conveniences, not universal boundaries. Different cultures use different calendars and periodizations. Store the original date expression, normalized interval or range where possible, precision, certainty and calendar context. Do not infer an exact year from a broad historical range. Separate when a work was conceived, when a version was published, when an event occurred, when an artifact was captured and when Alexandria last verified it.

**AX-020.03 — Source requirement / design constraint:** Time-aware discovery should support two different questions: "find works about the year 1500" and "find works known or published by 1500." The latter should exclude modern interpretations from its primary result set while offering them in a separate comparison view. Future views must be labeled speculative rather than implying direct access to future knowledge.

**Reference scenario:** Illustrative case.  A user examines astronomy before modern telescopes, then switches to present understanding. The historical results show their availability and date uncertainty, while modern analysis appears separately.

**Acceptance gate:** Proposed acceptance gate.  Temporal filters are tested against BCE dates, uncertain intervals, translated later editions and future projections; the interface states whether it filters subject date or publication date. Record reproducible evidence and independent review under Document II.

### AX-021 — Alexandria Knowledge Worthiness Standard (AKWS)

Source: CHAPTER 021  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-021.01 — Source requirement / design constraint:** AKWS is a proposed admission doctrine: a resource merits consideration when it contains meaningful intellectual, scientific, historical, cultural, practical, creative, philosophical, educational, evidentiary, documentary, preservational, speculative or referential value. At least one meaningful dimension can justify discovery. This is not a formula that converts the dignity of a cultural record into a single score. A photograph may be significant without text; a proof may have no immediate practical application; an obsolete manual may preserve a lost technique; a refuted paper may illuminate the history of a discipline.

**AX-021.02 — Source requirement / design constraint:** Operationally, the system should first recognize resource type and substantive content. It then records why the work could matter, using evidence such as a source catalogue, a citation, an identified author, a historical context, a unique observation or an institutional collection. Absence of an established author is not grounds for rejection. Unknown provenance should be visible; uncertain cases should enter a review lane with a documented reason rather than be invisibly discarded.

**AX-021.03 — Source requirement / design constraint:** Automated relevance classifiers should be used to prioritize rather than make irreversible cultural judgments. Evaluate bias by language, region, medium, subject and source type. Keep a sampled set of deferred and rejected candidates for human audit, subject to retention limits and privacy/safety restrictions. Avoid treating click counts, publisher prestige or model confidence as definitive measures of significance.

**Reference scenario:** Illustrative case.  An obscure annotated map is discovered on a small museum site. It has limited readership but strong documentary and preservation value. The registry records the institutional context and rights decision rather than discarding it for lack of popularity.

**Acceptance gate:** Proposed acceptance gate.  Reviewers can inspect a candidate's admission rationale, override suggested categories and report systematic exclusion. A benchmark contains rare, low-resource-language and unconventional works as well as mainstream publications. Record reproducible evidence and independent review under Document II.

### AX-022 — Separate worthiness from credibility, rights and ranking

Source: CHAPTER 022  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-022.01 — Source requirement / design constraint:** A valuable source can be scientifically incorrect, and a scientifically credible source can be legally unavailable for copying. Admission decisions must therefore keep at least four axes independent: intellectual significance, provenance and evidence status, permitted uses, and presentation/ranking context. These distinctions prevent a project devoted to preservation from becoming an indiscriminate amplifier of harmful or deceptive content, and prevent a rights restriction from erasing the legitimate bibliographic existence of a work.

**AX-022.02 — Source requirement / design constraint:** Proposed worthiness indicators include originality, rarity, practical usefulness, documentary relevance, connection to other works and vulnerability to loss. Credibility assessment depends on the claim type and available evidence. Rights decisions include permission to store metadata, retrieve bytes, extract text, generate derivatives, display snippets, redistribute, mirror and provide downloads. Privacy and safety are separate checks even where copyright permits use. Ranking should consider relevance and context, with high-risk assertions requiring responsible presentation.

**AX-022.03 — Source requirement / design constraint:** The prior discussion illustrated a historically significant manuscript whose scientific claim had little validity. Do not treat the example's numerical values as a calibrated scoring model. Prefer qualitative reason codes and evidence-backed assessments until validation demonstrates reliable scoring. A reviewer should be able to explain why a work was catalogued, why a claim is disputed and why only an external link is offered.

**Reference scenario:** Illustrative case.  A historical medical tract is authentic and rare but its remedies are unsupported and unsafe by modern standards. Alexandria can document the work, context and rebuttal without recommending the remedies as medical guidance.

**Acceptance gate:** Proposed acceptance gate.  Independent fields and permissions are verified in UI and API tests; updating a rights decision does not alter an evidence assessment, and a high worthiness label does not bypass legal or safety rules. Record reproducible evidence and independent review under Document II.

### AX-023 — Admission, exclusions and contextual exceptions

Source: CHAPTER 023  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-023.01 — Source requirement / design constraint:** The Knowledge Admission Protocol turns the doctrine into a staged workflow. A candidate arrives from a source or a human contribution. Relevance is screened, identity and provenance are recorded, rights and safety are evaluated, the work and its assertions are classified, duplicate relationships are identified, and a disposition is assigned. The dispositions include acquire and preserve authorized content, index permitted metadata and link externally, defer pending review, restrict access, or reject. Decisions must include reasons and dates, not merely a pass/fail flag.

**AX-023.02 — Source requirement / design constraint:** Spam, repetitive advertisements, automated SEO filler and meaningless duplications are generally low priority. Ordinary social media chatter is not a target of autonomous acquisition, but an authenticated public post may document a significant event. A historic advertisement may have substantial cultural or economic value. Fabricated research can be studied as a record of misconduct; it must not be presented as valid evidence. AI-generated works should be evaluated for substance, authorship disclosure, accuracy and rights rather than rejected or admitted solely because a model was involved.

**AX-023.03 — Source requirement / design constraint:** Do not collect private personal information, evade access restrictions, redistribute unauthorized copyrighted works or expose dangerous actionable content in the name of universality. Malicious material may warrant safe analytical metadata or restricted research handling, but ordinary users should not be exposed to harmful files. Uncertain rights default to no acquisition, not a guess that a free-to-read page is free to copy. Records of rejected items must be minimal and protect sensitive content.

**Reference scenario:** Illustrative case.  A crawler finds an old advertisement, an SEO spam page and a modern restricted textbook. The first may enter a historical collection; the second is discarded with a spam reason; the third gets permitted bibliographic metadata and a lawful source link.

**Acceptance gate:** Proposed acceptance gate.  Run representative candidates through the pipeline and verify review queues, rights defaults, duplicate detection, transparency and safe suppression of prohibited material. Record reproducible evidence and independent review under Document II.

### AX-024 — Knowledge Work, Artifact, Claim, Concept and Passport

Source: CHAPTER 024  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-024.01 — Source requirement / design constraint:** The fundamental object in the original blueprint is a Knowledge Item with metadata separate from content. Edition III expands this into a unified model. A Work is an intellectual creation or documented expression; an Artifact is a particular file or representation; a Version or Edition reflects revision, translation or publication; a Source records origin and acquisition; a Claim is an assertion; Evidence links material to claims; a Concept represents an idea; an Entity represents a person, place, institution, object or event; a Relationship is a typed, sourced connection; a Question represents unresolved inquiry; and a Knowledge Experience captures documented observation or lived practice.

**AX-024.02 — Source requirement / design constraint:** The Knowledge Passport is a user-facing and machine-readable view of the record: title, original title, creator or contributor, domain, form, language, dates and precision, publication/edition, source references, rights per representation, identifiers, access status, hashes for stored content, related works, citations, assessment status, provenance and preservation priority. Missing information is explicit. Private contributor details and restricted source paths are not included in public exports. The passport can be generated from normalized records rather than duplicated independently across applications.

**AX-024.03 — Source requirement / design constraint:** Consider Newton's Principia, first published in 1687 in Latin. The underlying work, a particular Latin edition, a modern translation and a digitized scan are not interchangeable. Each representation may have distinct rights, corrections and citation coordinates. A claim about classical mechanics is not synonymous with the entire book. The catalogue should link them without erasing their identities.

**Reference scenario:** Illustrative case.  A user searches the Principia and sees distinct editions, source records, access rights and a citation path to an authorized version. A modern translation is not assumed public domain merely because the original text is old.

**Acceptance gate:** Proposed acceptance gate.  A test with two editions, two sources and one translation resolves the work identity while preserving representation-specific metadata and permissions. Record reproducible evidence and independent review under Document II.

## The universal library, preservation and the reader

### AX-025 — Universal Library: the authorized collection

Source: CHAPTER 025  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-025.01 — Source requirement / design constraint:** The library is the durable part of Alexandria, not an attempt to own everything discovered. It contains materials whose storage and access have a documented legal and ethical basis: public-domain works where applicable, appropriately licensed works, institutionally authorized content and original contributions under clear terms. External resources remain first-class catalogue records even when Alexandria cannot preserve their bytes. This lets the index grow faster than the physical archive without misleading users about access.

**AX-025.02 — Source requirement / design constraint:** Every stored artifact needs a stable identifier, media type, size, hash, source, acquisition date, rights record, storage location and lifecycle status. Originals should be kept apart from extracted text, thumbnails, translations, summaries and alternate encodings. The archive should support fixity checks, restoration and controlled withdrawal. A failed OCR job or duplicate metadata merge must not destroy the underlying authorized content.

**AX-025.03 — Source requirement / design constraint:** From the user's viewpoint, a work page answers what the work is, where it comes from, what versions exist, what can be read or downloaded and how to cite it. For works available only externally, direct access links and last-verified dates should be clear. An unavailable resource may still have historical significance but must not display an active reader button that leads nowhere.

**Reference scenario:** Illustrative case.  Openly licensed research, a restricted publisher article and a public-domain book appear together in a collection; their different access options are immediately visible.

**Acceptance gate:** Proposed acceptance gate.  Test local reading, external linking, restricted access, missing artifact recovery and rights revocation with a small genuine corpus. Record reproducible evidence and independent review under Document II.

### AX-026 — Work identity, editions and duplicate resolution

Source: CHAPTER 026  /  DATA ARCHITECTURE  /  G1. Status: UNASSESSED.

**AX-026.01 — Source requirement / design constraint:** The same intellectual work may appear under multiple identifiers, titles, languages, publishers and digital representations. Alexandria's Global Knowledge Catalogue should not display each source as a disconnected duplicate. At the same time, false merges are destructive: two authors may have the same name, and two works with similar titles may differ. Entity resolution must be conservative, reversible and auditable.

**AX-026.02 — Source requirement / design constraint:** Use explicit identifiers such as DOI, ISBN (edition-specific), institutional identifiers and source record IDs where available. Compare normalized titles, creators, publication dates, language, edition metadata and content hashes. A hash matches identical bytes, not intellectual equivalence; a scan and an ebook of the same work have different hashes. A translation is related to the original, not necessarily the same version. Candidate links can remain unresolved until sufficient evidence or review is available.

**AX-026.03 — Source requirement / design constraint:** When a merge occurs, maintain aliases, previous IDs and source-specific fields. Record conflicting assertions instead of choosing a winner without explanation. Search can group related versions under one work with a visible edition selector. If a merge was incorrect, split the records while preserving the citations and audit trail.

**Reference scenario:** Illustrative case.  On the Origin of Species is discovered through Project Gutenberg, Open Library, Internet Archive and a university. The original work is grouped while editions, scans, translations, rights and URLs remain separate. No live source availability is implied by this illustrative example.

**Acceptance gate:** Proposed acceptance gate.  A deduplication benchmark includes identical bytes, variant editions, translations, unrelated same-title works and ambiguous authors. False merges have a defined correction workflow. Record reproducible evidence and independent review under Document II.

### AX-027 — Reader and citation experience

Source: CHAPTER 027  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-027.01 — Source requirement / design constraint:** The reader is a core product, not a file download wrapper. It should offer a comfortable, accessible experience for PDF, EPUB, text, HTML and images, with appropriate audio and video controls for media. Users should be able to navigate a table of contents, search within a work, adjust typography and reading width, switch light/dark/sepia modes, bookmark and highlight passages, maintain private notes and cite specific pages or sections. Downloads and offline access depend on rights.

**AX-027.02 — Source requirement / design constraint:** The citation model should store the work ID, representation ID, edition and anchor. For paginated PDFs, use the visible page label and physical page index when they differ. For EPUB, use stable text anchors or locations; for video and audio, use time ranges; for datasets, use version and record or variable references. A reader should be able to return to the source segment from an annotation. When a work is updated, attempt anchor migration but retain the original citation if exact matching is not possible.

**AX-027.03 — Source requirement / design constraint:** Reader architecture must isolate untrusted documents, prevent embedded scripts from executing with app permissions and avoid automatically fetching unsafe external resources. Accessibility includes keyboard navigation, screen-reader semantics, selectable text, zoom, contrast, captions and an alternative representation where available. Private reading history and notes should remain private unless deliberately shared.

**Reference scenario:** Illustrative case.  A reader highlights an OCR passage in a scanned manuscript, compares the machine text to the image, copies a citation and saves a private annotation. A rights-restricted work offers a source link instead of local playback.

**Acceptance gate:** Proposed acceptance gate.  Demonstrate accessible reading, reliable citations, private annotations, content security and permission-aware download in supported formats. Record reproducible evidence and independent review under Document II.

### AX-028 — Contribution, upload and original preservation

Source: CHAPTER 028  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-028.01 — Source requirement / design constraint:** Contributors should be able to drag and drop files, select multiple resources, enter a permitted URL, paste original text or perform an authorized bulk import. The system first captures essential provenance, rights basis and consent. It validates type and size, detects duplicates, places the resource in a quarantine or processing queue, extracts metadata, suggests categories and lets the contributor review before publication. Anonymous or pseudonymous participation is supported where appropriate, but not at the expense of abuse controls.

**AX-028.02 — Source requirement / design constraint:** A source's identity should not be invented from an automated guess. Machine-extracted author, title, dates and language can be corrected. Keep the original authorized artifact unchanged; record edits to metadata and create a new version for changes to the content. Processing should be asynchronous, resumable and isolated. Users need clear progress and error states, such as "uploaded; text extraction pending" rather than an indefinite spinner.

**AX-028.03 — Source requirement / design constraint:** Original content and metadata must remain logically distinct. If the uploader withdraws consent or a valid rights complaint is received, enforce the appropriate restriction or removal through downstream indexes, caches, exports and mirrors according to policy and legal requirements. Do not promise immutable public distribution regardless of consent. Sensitive information should be minimized before publication and controlled separately from the public identity.

**Reference scenario:** Illustrative case.  A contributor uploads a digitized local manuscript with incomplete author details. The system suggests a language, identifies possible duplicates, requests rights context and publishes an authorized version with explicit unknown fields.

**Acceptance gate:** Proposed acceptance gate.  The original checksum survives processing failure, contributors can correct metadata, unsafe files are quarantined and publication never bypasses rights review. Record reproducible evidence and independent review under Document II.

### AX-029 — Collections, personal libraries and private annotations

Source: CHAPTER 029  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-029.01 — Source requirement / design constraint:** Collections offer intellectual organization beyond taxonomic browse. They can be created by individuals, researchers, communities and institutions; public, private, collaborative or link-shared; curated by theme, question, historical period, source type or intellectual journey. A collection contains references to works and optionally selected versions, editorial notes and ordering. It does not duplicate files or silently grant rights to everyone who can see it.

**AX-029.02 — Source requirement / design constraint:** The personal library should store bookmarks, reading progress, saved searches, highlights and annotations in a user-controlled space. Anonymous browsing should remain available, and optional local-first reading state can be kept on the device. Account-based synchronization is convenient but must be explicit. Sharing a collection must not automatically disclose reading history, private notes or unrelated memberships. A successor or estate may receive material only under lawful, explicit arrangements.

**AX-029.03 — Source requirement / design constraint:** Collections can become meaningful publications themselves when a curator explains selection criteria, context and source links. A research collection about ancient Egypt may include a primary text, a museum artifact, a lecture and a later critique. A public collection should disclose whether it is institutionally curated, community-maintained or algorithmically assembled. Generated collection descriptions remain distinct from source metadata.

**Reference scenario:** Illustrative case.  A reader creates a private collection on the history of agriculture, later shares only a curated public copy with selected notes and links. Restricted full texts remain restricted.

**Acceptance gate:** Proposed acceptance gate.  Permission tests cover private, collaborative and public collections, removal of a member, rights changes to included works and export of citations without exposing private data. Record reproducible evidence and independent review under Document II.

### AX-030 — Media-neutral storage and archival representations

Source: CHAPTER 030  /  TECHNICAL FOUNDATION  /  G1–G2. Status: UNASSESSED.

**AX-030.01 — Source requirement / design constraint:** Alexandria's content is not confined to PDFs. The model should accommodate books and manuscripts; articles, papers and theses; images, maps and diagrams; audio, podcasts, oral histories and lectures; video and demonstrations; data and software; interactive simulations and 3D objects. Media neutrality means the intellectual value of a work is not determined by its file format. However, each representation requires suitable processing, rights checks and accessibility alternatives.

**AX-030.02 — Source requirement / design constraint:** Store original bytes in a durable object store where authorized. Maintain a representation manifest for extracted text, thumbnails, previews, audio encodings, subtitles, OCR, transcriptions and format conversions. Each derivative has a creator or process version, input hash, output hash, creation time and rights basis. A derivative must not be presented as a faithful original without appropriate labeling. Some formats are dangerous to render directly; isolate parsers and require safe output representations.

**AX-030.03 — Source requirement / design constraint:** For long-term preservation, prefer open documented formats and preserve originals alongside migration outputs. A checksum verifies byte integrity, not authenticity of the source's claims. Format migration should maintain traceability and document what may have been lost, such as layout, color or interactive behavior. For restricted content, preserve only what is authorized; metadata can describe missing or inaccessible representations.

**Reference scenario:** Illustrative case.  A digitized oral history has an original audio file, approved compressed access copy, machine transcript, corrected transcript and translated excerpt. Each has its own permissions and provenance.

**Acceptance gate:** Proposed acceptance gate.  The representation manifest accurately ties every derivative to its source; files can be verified and restored without conflating generated text with original audio. Record reproducible evidence and independent review under Document II.

### AX-031 — Preservation, fixity and the archive of lost knowledge

Source: CHAPTER 031  /  TECHNICAL FOUNDATION  /  G1–G4. Status: UNASSESSED.

**AX-031.01 — Source requirement / design constraint:** Preservation is a managed process involving integrity, redundancy, format stewardship, documented rights and restoration. A content hash detects whether bytes changed; independent copies protect against some failures; manifests identify versions; periodic checks reveal corruption; restoration drills prove recoverability. None of these alone establishes provenance or ensures that future software can interpret the record.

**AX-031.02 — Source requirement / design constraint:** The Archive of Lost Knowledge extends the scope to works whose original artifacts are missing, destroyed, inaccessible or not yet digitized. Such records can preserve bibliographic references, known citations, historical descriptions, excerpts where lawful, locations where the work was last recorded and the uncertainty of its existence. A conjectural reconstruction is a separate work, clearly labeled. The system should not fill a missing manuscript with generated text and represent it as the lost original.

**AX-031.03 — Source requirement / design constraint:** Prioritize rare, endangered and foundational authorized works based on recoverability risk, cultural stewardship, intellectual value and preservation cost. Retain a transparent selection rationale. A source failure should trigger a check for legitimate alternatives, not automatic copying of restricted material. Archival records can also document known gaps so researchers can focus on recovering or contextualizing them.

**Reference scenario:** Illustrative case.  A work cited by several historical authors is no longer available. The catalogue records those references, the dates and uncertainties, alternative names and any lawful fragments without pretending the full work has been recovered.

**Acceptance gate:** Proposed acceptance gate.  Restoration from an authorized replica passes checksum and metadata verification; a lost-work record displays explicit absence and does not generate fictional full text. Record reproducible evidence and independent review under Document II.

### AX-032 — Alexandria Ark and offline institutional stewardship

Source: CHAPTER 032  /  STRATEGIC PROPOSAL  /  G3–G4. Status: UNASSESSED.

**AX-032.01 — Source requirement / design constraint:** The Alexandria Ark is the preservation initiative for selected knowledge of exceptional long-term importance. It is not a promise to archive every resource forever. The Ark should focus on authorized core collections in mathematics, science, medicine, agriculture, engineering, history, literature, languages and cultural records, selected through transparent and culturally diverse stewardship. The selection must include context, formats and documentation necessary for future interpretation.

**AX-032.02 — Source requirement / design constraint:** A package should contain a signed or authenticated manifest, persistent IDs, rights and restrictions, checksums, metadata, original or approved representations, index data and recovery instructions. Independent institutions may keep copies under a stewardship agreement; not all records are suitable for irrevocable distributed replication. Copies must be verified periodically and restored in test environments. Offline institutions may operate a local catalogue and synchronize authorized updates through versioned packages.

**AX-032.03 — Source requirement / design constraint:** The threat model includes infrastructure failures, provider shutdown, corruption, accidental deletion, governance changes and format obsolescence. Separate operational backups, long-term archive copies and public offline packages. Recovery objectives should be documented by collection importance and tested rather than advertised without evidence. Independence requires both technological portability and responsible agreements among custodians.

**Reference scenario:** Illustrative case.  A library receives an offline collection of public-domain texts and permitted educational resources. It verifies the manifest, serves local search and later applies a signed update without overwriting user notes.

**Acceptance gate:** Proposed acceptance gate.  A clean environment can restore the selected collection and run local search; rights restrictions survive export and sync; missing or damaged artifacts are reported clearly. Record reproducible evidence and independent review under Document II.

## Autonomous discovery, global crawler and universal search

### AX-033 — ADE: autonomous global knowledge discovery

Source: CHAPTER 033  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-033.01 — Source requirement / design constraint:** The Alexandria Discovery Engine (ADE) is a continuous acquisition and synchronization system. It searches for intellectual works even when no user initiates a query. Its mandate is not to scrape everything visible on the web. It discovers, classifies, identifies, records provenance, checks rights, deduplicates, indexes and where authorized acquires works. It updates previously observed sources and monitors corrections, withdrawals, new versions and newly available materials.

**AX-033.02 — Source requirement / design constraint:** ADE consists of eight cooperating capabilities: Source Discovery, Global Knowledge Crawler, API Harvesting, Knowledge Acquisition, Knowledge Extraction, Knowledge Deduplication, Rights and Provenance, and Continuous Synchronization. These are responsibility boundaries rather than necessarily eight independently deployed services. The first version can be a modular worker with a source registry, durable job queue and common records. Separation allows a new API connector or parsing library to be introduced without rewriting search or permissions.

**AX-033.03 — Source requirement / design constraint:** The engine supports autonomous, on-demand and directed discovery. Autonomous jobs maintain approved source cohorts. On-demand jobs may query external sources for a search and merge results without permanent acquisition unless policy allows. Directed jobs investigate a topic, author, institution or period within resource and permission budgets. All produce actual candidate records and source links, not only counters.

**Reference scenario:** Illustrative case.  An approved institutional feed publishes a new paper. ADE detects it, creates a source record, evaluates permitted uses, resolves the work, publishes a searchable metadata entry and schedules version monitoring. Authorized full text is acquired only if conditions allow.

**Acceptance gate:** Proposed acceptance gate.  Demonstrate a real approved connector end-to-end, including restart recovery, quota control, source provenance, duplicate resolution and actionable search results. Record reproducible evidence and independent review under Document II.

### AX-034 — Registry of knowledge sources and discovery of new institutions

Source: CHAPTER 034  /  TECHNICAL FOUNDATION  /  G1. Status: UNASSESSED.

**AX-034.01 — Source requirement / design constraint:** A source registry is the control plane for acquisition. Each registered source has an identity, owner or steward, source class, endpoint, supported protocol, scope, policy references, permitted operations, credentials reference if required, rate and concurrency limits, crawl budget, language/region coverage, review date, synchronization cursor, health state and contact route. The record should distinguish authorization to query metadata from authorization to copy or redistribute content. It must support disabling a connector without losing existing lawful records.

**AX-034.02 — Source requirement / design constraint:** New sources can be proposed by users, administrators, institutional partners or discovery of links and repository directories. Automatic source discovery creates candidates, not automatically trusted connectors. A validation process assesses the official domain, documentation, terms, data types, licensing, available bulk exports, source reliability, privacy risks and technical feasibility. The system should prefer structured and expressly supported access channels to arbitrary scraping.

**AX-034.03 — Source requirement / design constraint:** A balanced registry includes books and archives, scientific and technical repositories, museum collections, national and local libraries, multilingual sources, datasets, software, oral history projects and independent publishers. Avoid overrepresentation of easily indexed English-language institutions. Coverage metrics should expose gaps and guide outreach. The platform can discover metadata for restricted sources where permitted without implying permission to read or copy their content.

**Reference scenario:** Illustrative case.  A user nominates a small university repository. ADE discovers an OAI-PMH endpoint; an administrator reviews its policy, samples records and establishes a bounded pilot before scheduling it.

**Acceptance gate:** Proposed acceptance gate.  A registry review verifies policy dates, endpoint documentation, budget, contact and disable controls for each production source; unknown sources cannot be activated by a link alone. Record reproducible evidence and independent review under Document II.

### AX-035 — Open Library, Internet Archive and book discovery

Source: CHAPTER 035  /  SOURCE STRATEGY  /  G1. Status: UNASSESSED.

**AX-035.01 — Source requirement / design constraint:** Book discovery should start with structured bibliographic sources. Open Library offers records about works, editions and authors; Internet Archive includes a broad collection of digitized materials and other media; Project Gutenberg distributes public-domain or otherwise authorized texts according to its own rights framework; HathiTrust, Wikisource, national libraries and other repositories can supply records or accessible materials subject to their policies. These sources have different rights, APIs, bulk data options and geographical constraints. Inclusion in a source registry is not evidence that a connector is operational or that all files are free to redistribute.

**AX-035.02 — Source requirement / design constraint:** A book connector should map source identifiers to work, edition and author records, retain publisher and publication dates, language, ISBN where available and links to source pages. Rights are evaluated per representation and jurisdiction; availability through controlled borrowing or a restricted reader is not a license to copy. When a source offers a bulk catalogue, prefer its documented bulk mechanism over millions of individual requests. Keep the source attribution even after deduplication.

**AX-035.03 — Source requirement / design constraint:** A reader should see the difference between bibliographic discovery, full-text local reading, lawful external access and availability unknown. The catalogue may identify a work that has no known authorized digital copy. Changes in source links, access terms and editions should be synchronized without losing earlier provenance.

**Reference scenario:** Illustrative case.  The same nineteenth-century book has catalogue records and several digitizations. ADE groups them at work level, shows each edition and links to the permitted source. A controlled digital loan is not downloaded for redistribution.

**Acceptance gate:** Proposed acceptance gate.  Pilot a bounded book dataset with distinct editions, authors and rights; demonstrate actual access options and conservative duplicate handling. Review current API and usage documentation before deployment. Record reproducible evidence and independent review under Document II.

### AX-036 — Scientific, academic and dataset acquisition

Source: CHAPTER 036  /  SOURCE STRATEGY  /  G1. Status: UNASSESSED.

**AX-036.01 — Source requirement / design constraint:** Prospective scholarly sources include OpenAlex, Crossref, DataCite, arXiv, PubMed Central, DOAJ, CORE, Zenodo, OpenAIRE and Semantic Scholar, as well as university repositories. Their offerings differ: some primarily provide metadata or citations, some host open full text, and some expose datasets or software. Rights vary by work and endpoint. ADE should use documented APIs, snapshots or repository harvesting and preserve persistent identifiers and source attribution.

**AX-036.02 — Source requirement / design constraint:** A scholarly work may have a preprint, accepted manuscript, version of record, correction, dataset and software. The catalogue must not collapse them into one file. Record DOI and other identifiers, authors, affiliations when public and relevant, publication type, venue, dates, license, references, version and retraction or correction status where available. Keep the source assertion of open access separate from Alexandria's rights decision. For full-text extraction, evaluate format and permission before processing.

**AX-036.03 — Source requirement / design constraint:** Search must return actionable records, including citation and legitimate access options. Users should be able to filter preprints, peer-reviewed publications, reviews, datasets, dates, subject and language. Peer review is a publication status, not proof that every claim is true. Updates must retain a trail to earlier versions and make retractions visible in results and generated summaries.

**Reference scenario:** Illustrative case.  A preprint later becomes a journal article and a dataset receives a revision. ADE creates linked versions and updates the public record rather than replacing the preprint with a file it may not lawfully store.

**Acceptance gate:** Proposed acceptance gate.  A live, authorized scholarly cohort produces real results; test DOI resolution, version mapping, retraction updates and source attribution. Current quotas and license terms require per-source verification. Record reproducible evidence and independent review under Document II.

### AX-037 — Historical, museum, cultural and open-data discovery

Source: CHAPTER 037  /  SOURCE STRATEGY  /  G1–G2. Status: UNASSESSED.

**AX-037.01 — Source requirement / design constraint:** Prospective sources include the Library of Congress, Smithsonian Open Access, Europeana, Digital Public Library of America, UNESCO Digital Library, British Library, Gallica, Wikimedia Commons, national archives and community collections. Open data and technical resources may include NASA, World Bank Open Data, UN Data, DataCite, GitHub and OpenStreetMap. These examples provide a global direction but cannot substitute for verifying individual items, licenses, data provenance, API conditions and access rights. Many museum records expose metadata more freely than images or reproductions.

**AX-037.02 — Source requirement / design constraint:** Connectors should capture object identifiers, titles, original language, contributors, date ranges, collection, institution, physical or digital representation, descriptive context, rights statement and source URL. For datasets, retain units, schema, release date, geographic coverage, methodology and version. Software needs repository, commit or release identity, license and security-aware treatment. A 3D object may have separate rights for mesh, texture, scan and underlying cultural artifact.

**AX-037.03 — Source requirement / design constraint:** Community and cultural materials require additional care: public availability does not erase cultural restrictions, consent or the risk of harm from exposing sensitive locations. Use institution-provided previews and manifests where allowed, and link back to original contextual pages. Permit metadata-only records where image rights are unknown. A global library should seek institutions across regions, not just those with large existing digitization budgets.

**Reference scenario:** Illustrative case.  A museum publishes a public catalogue of an artifact with restricted photography. Alexandria records permitted metadata, source and context, but does not show or redistribute the image unless expressly allowed.

**Acceptance gate:** Proposed acceptance gate.  Test separate rights for metadata, preview, full-resolution image and 3D representation; ensure dataset units and versions survive normalization. Record reproducible evidence and independent review under Document II.

### AX-038 — Structured acquisition: APIs, OAI-PMH, OPDS and IIIF

Source: CHAPTER 038  /  TECHNICAL PROPOSAL  /  G1. Status: UNASSESSED.

**AX-038.01 — Source requirement / design constraint:** Structured harvesting reduces load on publishers and improves reliability. REST or other documented APIs support query and pagination. OAI-PMH is a metadata harvesting protocol used by repositories; OPDS represents publication catalogues; IIIF supports interoperable access to digital images and presentation manifests; RSS/Atom provide update feeds; XML sitemaps describe available URLs. Metadata schemas such as Dublin Core and MARC21 and identifiers such as DOI, ISBN and ORCID support normalization. WARC is useful for authorized web archival captures. None of these technical mechanisms grants rights beyond the applicable terms and licenses.

**AX-038.02 — Source requirement / design constraint:** Define a connector contract: discover source capabilities, list or search records, fetch detail metadata, evaluate rights policy, retrieve permitted content, map into canonical records, persist a checkpoint and report health. Checkpoints must be durable. Pagination tokens, dates and incremental markers must not be confused; retries should be idempotent. Store raw source payloads only when permitted and necessary, with bounded retention and a pointer to the normalized record.

**AX-038.03 — Source requirement / design constraint:** Prefer bulk snapshots for initial loading where expressly supported; use incremental harvest for updates. Keep source-specific extensions rather than flattening all metadata into vague strings. Test against representative records, malformed payloads, pagination boundaries, deleted records, rate limits and network failure. Changes to source schemas require connector versioning and a rollback plan.

**Reference scenario:** Illustrative case.  An institutional OAI-PMH harvest receives a page of records and a resumption token. The job persists a checkpoint after transactional writes; a restart resumes safely without creating duplicates.

**Acceptance gate:** Proposed acceptance gate.  A connector contract suite covers schema changes, missing fields, rate limits, incremental sync and rights mapping. No connector is enabled merely because it can technically access an endpoint. Record reproducible evidence and independent review under Document II.

### AX-039 — Global crawler: controlled public web discovery

Source: CHAPTER 039  /  TECHNICAL FOUNDATION  /  G1. Status: UNASSESSED.

**AX-039.01 — Source requirement / design constraint:** When structured access is unavailable and crawling is authorized, ADE maintains a URL frontier. Each queued target has source identity, canonical candidate URL, crawl reason, depth, priority, retry state, schedule and policy context. Before fetching, enforce scope, allowed schemes, robots directives, terms, rate and concurrency budgets, and network security restrictions. Do not bypass login, paywalls, anti-bot protections or access controls. Robots permission alone is not a general license to copy or redistribute.

**AX-039.02 — Source requirement / design constraint:** The fetcher uses an identifiable agent and contact information where appropriate, honors server responses and backoff signals, and limits response size, redirect count, time and content type. Do not follow redirects into private or local networks; protect against server-side request forgery and malicious content. A parser extracts permitted titles, canonical references, language, metadata, citations and text where authorized. Discovered links become candidates subject to the registry and crawl policy, not an unbounded recursion.

**AX-039.03 — Source requirement / design constraint:** The frontier prioritizes known legitimate sources, meaningful changes and works likely to satisfy AKWS. Record failures and coverage gaps. Avoid hammering small institutions; source-defined limits take precedence over cloud capacity. Retry transient failures with bounded exponential backoff and quarantine persistent failures. The crawl can run remotely and stop automatically when resource budgets are exhausted.

**Reference scenario:** Illustrative case.  An authorized archive's sitemap lists new items; ADE fetches only relevant permitted pages, handles a 429 response, delays the host and preserves last-known results while a retry is scheduled.

**Acceptance gate:** Proposed acceptance gate.  Test robots exclusions, redirect security, rate limiting, duplicate URLs, malformed HTML, timeouts and kill-switch behavior. No request is made when its policy gate is unresolved. Record reproducible evidence and independent review under Document II.

### AX-040 — Common Crawl and public web datasets

Source: CHAPTER 040  /  INFRASTRUCTURE PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-040.01 — Source requirement / design constraint:** The prior discussion proposed Common Crawl as a way to reuse existing web acquisition infrastructure rather than reproduce a global crawl from scratch. Its public data includes archived web captures and indexes; access to the dataset is free, but processing, storage, networking and rights assessment remain separate costs. The URL index is not a universal keyword-search API. Alexandria should use the documented columnar index or approved bulk mechanisms for broad filtering and targeted captures rather than overloading public interactive services. Source note [R1–R2] documents the available access pathways.

**AX-040.02 — Source requirement / design constraint:** A practical pipeline filters by known domains, media types, capture dates and URL patterns relevant to the approved registry, selects small candidate subsets, fetches the necessary archive records and extracts permitted metadata or content. Store the capture identifier, original URL, capture date, source policy and provenance. A historical capture may be obsolete or include personal information or content no longer authorized for display. Assess each intended use rather than assuming free dataset access means free republication of every captured page.

**AX-040.03 — Source requirement / design constraint:** Start with a limited corpus of known institutional domains, compare coverage against live APIs, and measure processing and search usefulness. Direct source feeds may be preferable for authoritative updates. Large-scale full-text indexing requires considerable resources even if crawl data are freely accessible. The zero-budget mode should select narrow subsets and favor federated search over an attempted local copy of the entire web.

**Reference scenario:** Illustrative case.  Alexandria discovers an old URL from an approved archive, locates a relevant capture and records the date and last-known title. It links to a lawful live or archived source when available and clearly distinguishes historical capture from current availability.

**Acceptance gate:** Proposed acceptance gate.  Benchmark a small permitted subset, record CPU, bytes, storage and useful unique works, and enforce source/capture rights checks before public display. Record reproducible evidence and independent review under Document II.

### AX-041 — The acquisition and synchronization state machine

Source: CHAPTER 041  /  TECHNICAL FOUNDATION  /  G1. Status: UNASSESSED.

**AX-041.01 — Source requirement / design constraint:** Each discovered resource progresses through explicit states: candidate, policy review, metadata accepted, identity resolved or unresolved, acquisition authorized or external-only, fetch in progress, quarantined, processed, indexed, published, deferred, restricted, withdrawn or superseded. These are workflow states; keep rights permissions and epistemic assessments separate. Transitions should be transactional and auditable. A job must not publish an artifact simply because parsing succeeded.

**AX-041.02 — Source requirement / design constraint:** For an approved resource, persist source identity and canonical metadata before optionally acquiring bytes. Verify size, type, checksums and parser safety; store authorized originals; enqueue extraction and classification; write derived metadata; update the work graph and search index; publish when requirements are met. Failed or duplicate jobs should be safe to retry. Use idempotency keys based on source identity, record version and operation. Store error class and retry schedule rather than losing the candidate.

**AX-041.03 — Source requirement / design constraint:** Continuous synchronization uses source-supported update mechanisms or bounded revalidation. A changed URL, a corrected author name, a new edition, a license change or a retraction requires different handling. Retain historical source assertions when lawful, update the current view and propagate changes to search, recommendations, exports and caches. If the source becomes unavailable, display last verification time and alternatives. Deletion or withdrawal requests must trigger policy-aware propagation.

**Reference scenario:** Illustrative case.  A publisher changes a record's license and issues a correction. ADE updates permission flags, links the corrected version, removes prohibited derivatives from public access and records the event for review.

**Acceptance gate:** Proposed acceptance gate.  Simulate crash after each state transition, replay the job, and verify idempotency, correct visibility and audit trails. A restricted item cannot leak through a stale cache. Record reproducible evidence and independent review under Document II.

### AX-042 — Global Knowledge Catalogue and federated index (AFKI)

Source: CHAPTER 042  /  TECHNICAL FOUNDATION  /  G1–G4. Status: UNASSESSED.

**AX-042.01 — Source requirement / design constraint:** The Global Knowledge Catalogue maintains identities, sources, editions, relationships and permitted metadata. The Alexandria Federated Knowledge Index (AFKI) is a complementary retrieval capability that queries external indexes and merges results without necessarily storing their entire contents. A local catalogue enables fast, stable records and archival links; federation broadens coverage with lower storage cost but depends on source availability, semantics and rate limits. The architecture should support both rather than insisting that every discovery become a local row or file.

**AX-042.02 — Source requirement / design constraint:** For external queries, adapters map user intent to supported source filters, execute within bounded latency and permission budgets, normalize candidate results, resolve identifiers, group duplicates and rank by relevance and evidence context. Preserve source attribution and show whether a result is local, external or cached. Do not imply that a failed external service means no results exist. Provide partial results and a clear coverage notice. Cache only permitted metadata and honor expiry or withdrawal conditions.

**AX-042.03 — Source requirement / design constraint:** A work may be discovered by federation, subsequently added to the catalogue and later acquired if authorized. Maintain stable IDs once accepted, without inventing them for every transient response. Federation nodes should exchange supported queries and records using documented contracts, not require identical storage engines. This enables institutional autonomy and reduces dependence on one provider.

**Reference scenario:** Illustrative case.  A search for an ancient manuscript queries local records and two permitted external catalogues. One times out; the interface returns local and available external results with a clear partial-coverage message.

**Acceptance gate:** Proposed acceptance gate.  Verify deduplication across source responses, bounded timeout, source links, permission-aware caching and stable results when one connector fails. Record reproducible evidence and independent review under Document II.

### AX-043 — Universal Search: relevance, filters and result quality

Source: CHAPTER 043  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-043.01 — Source requirement / design constraint:** Universal Search is not confined to Alexandria's own holdings. It must search permitted local records and external sources through the discovery and federation layers. It supports exact titles, quotations, authors and identifiers; full-text search where allowed; semantic queries; questions; research filters; and later multimodal retrieval. The result should identify the work, version, source, date, language, type, rights or access, useful excerpt when permitted and a clear action to read, listen, watch or visit the original.

**AX-043.02 — Source requirement / design constraint:** A CPU-first starting point is PostgreSQL full-text search and trigram matching with metadata indexes. Ranking can combine title/author matches, term relevance, source and date context, deduplicated work identity and user-selected filters. Semantic search can be introduced with a bounded embedding index, evaluated against lexical baselines. No AI summary should replace results or create unsupported citations. Later, a dedicated search engine may be justified by volume, latency or complex filters.

**AX-043.03 — Source requirement / design constraint:** Relevance evaluation should use a diverse gold query set, including exact identifiers, obscure works, multilingual terms, broad questions, ambiguous names, ancient records, and external-only resources. Measure retrieval success, click-through to accessible sources, duplicate rate, latency and coverage. Avoid equating more indexed URLs with a better result. The previous implementation concern was counts without useful search results; the acceptance gate explicitly prevents this failure.

**Reference scenario:** Illustrative case.  A user searches for Nebuchadnezzar. Results include distinct historical sources, later scholarship, related concepts and permitted external references with date and type filters. Unsupported theories are not surfaced as fact.

**Acceptance gate:** Proposed acceptance gate.  A query returns a usable results list linked to real records. Empty and partial states explain limitations; a benchmark compares relevance and latency across local and federated retrieval. Record reproducible evidence and independent review under Document II.

### AX-044 — Discovery modes, monitoring and operations console

Source: CHAPTER 044  /  TECHNICAL FOUNDATION  /  G1. Status: UNASSESSED.

**AX-044.01 — Source requirement / design constraint:** Autonomous discovery maintains scheduled approved source cohorts. On-demand discovery broadens a specific user query when local results are insufficient and source policies permit it. Directed discovery is a bounded administrator or user request to investigate a subject, collection, period, author or institution. All three modes share permissions, normalization, identity and resource budgets; none may create an unbounded job through arbitrary user input.

**AX-044.02 — Source requirement / design constraint:** The operations console should show source health, records discovered, unique works created, duplicates, authorized acquisitions, deferred rights reviews, index lag, retry and failure classes, bytes processed, CPU, storage and source quotas. A successful count is a distinct unique record with provenance and an actionable access path, not a raw fetch. Show source and processing coverage gaps rather than presenting inflated global totals.

**AX-044.03 — Source requirement / design constraint:** Operators need pause, resume, cancel, disable-source and budget controls. Jobs use durable queues, checkpoints, leases, visibility timeouts and retry limits. A dead-letter queue requires review. The system should keep working when the founder's PC is off, provided remote services remain available. If a free-tier quota is exhausted, pause and resume in a documented window rather than silently charging or rotating accounts to evade limits.

**Reference scenario:** Illustrative case.  A directed job investigates the Kingdom of Kush across three approved sources. The administrator limits the date range and cost; the job returns a curated candidate set with rights and provenance, and schedules approved monitoring only if enabled.

**Acceptance gate:** Proposed acceptance gate.  A remotely deployed test continues without the local machine, survives a worker restart, exposes meaningful result metrics and pauses when the configured quota is reached. Record reproducible evidence and independent review under Document II.

## Evidence, intellectual relationships and knowledge intelligence

### AX-045 — The Evidence Engine: assertions rather than entire documents

Source: CHAPTER 045  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-045.01 — Source requirement / design constraint:** The Evidence Engine is a structured environment for understanding what a source claims, what supports it and what challenges it. It is not an automated judge of truth. Treat the work and its constituent claims separately. A publication may contain a sound measurement, a flawed inference, an accurate quotation and an unsupported extrapolation. Assigning one trust score to the whole document obscures these distinctions. The engine should identify claim candidates, their precise source locations, context, scope and modality: observation, reported fact, causal assertion, hypothesis, interpretation, value judgment or belief.

**AX-045.02 — Source requirement / design constraint:** Each evidence link needs an original source anchor, relation type, relevance, direction, method, limitations, provenance and assessment date. Supporting and challenging evidence are not simply counted. Several websites may reproduce the same original claim; group dependent sources where provenance is known. A high-quality independent replication may be more informative than many derivative summaries. A formal proof and a historical testimony require different modes of evaluation. Machine-generated links should remain suggestions until reviewed or clearly labeled as such.

**AX-045.03 — Source requirement / design constraint:** The interface should make the underlying record inspectable. A user can open a source passage, see relevant context, inspect study design where available, and explore the reasons for a disputed status. Where evidence is insufficient, the engine should say so. High-consequence topics require proportionate expert review and safe presentation. Never construct a fabricated citation or claim stronger support than the underlying source supplies.

**Reference scenario:** Illustrative case.  A news article repeats a finding from a single paper and ten other outlets repeat the news article. ADE records all source identities; the Evidence Engine identifies the shared primary source rather than implying ten independent confirmations.

**Acceptance gate:** Proposed acceptance gate.  A reviewed claim corpus tests anchor accuracy, dependency grouping, support/challenge classification, correction handling and abstention on insufficient evidence. Record reproducible evidence and independent review under Document II.

### AX-046 — The intellectual debate engine

Source: CHAPTER 046  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-046.01 — Source requirement / design constraint:** Debate should be grounded in actual arguments and sources, not generated adversarial performances that create artificial symmetry. Alexandria's debate experience lets a reader identify competing positions, the questions on which they disagree, the premises used, available empirical tests and the strength and limitations of evidence. A philosophical question may have several defensible traditions; a scientific claim contradicted by robust evidence should not be elevated to equal weight merely to fill a two-column layout.

**AX-046.02 — Source requirement / design constraint:** For a topic such as consciousness, the interface might organize physicalism, dualism and panpsychism as philosophical positions, separately presenting neuroscientific findings, methodological constraints and open questions about subjective experience. A source can be cited as an example of an argument rather than proof. Editors should distinguish a view's prevalence, philosophical coherence and empirical support. Summaries of opposing views must reflect the strongest documented formulation rather than caricature.

**AX-046.03 — Source requirement / design constraint:** A debate record is versioned, with source references and links to claim/evidence records. Community corrections can propose omitted sources or flag misrepresentation. Moderation addresses harassment, unsupported harmful allegations and unsafe content while permitting good-faith disagreement. The system must not imply that a user has to choose one side before exploring a subject.

**Reference scenario:** Illustrative case.  A user opens a disputed philosophical question, reads arguments from several traditions, compares evidence where empirical claims are made and saves sources instead of receiving a forced verdict.

**Acceptance gate:** Proposed acceptance gate.  Reviewed topics demonstrate fair summaries, appropriate evidentiary proportionality, source links and clear distinctions between philosophical arguments and empirical findings. Record reproducible evidence and independent review under Document II.

### AX-047 — Atlas of Human Knowledge

Source: CHAPTER 047  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-047.01 — Source requirement / design constraint:** The Atlas transforms conceptual navigation into an exploratory environment. Rather than a static directory, it presents disciplines, topics, concepts, people, works and historical periods as connected regions. The visual metaphor may resemble a map or a universe, but node position must never imply scientific authority or geographical location unless explicitly based on such data. The graph is navigable through search and textual alternatives, not only a dense visual display.

**AX-047.02 — Source requirement / design constraint:** The underlying graph contains typed relations: part of a field, prerequisite, cites, translates, discusses, supports, challenges, historically precedes or has documented influence. A similarity edge is distinct from a causal or historical influence edge. Each edge records evidence, source and origin. Use progressive disclosure: begin with a selected concept and nearby high-value relationships, allow filtering by type and time, and expand only as needed. Precompute layouts or clusters where beneficial, with lightweight list views for low-resource devices.

**AX-047.03 — Source requirement / design constraint:** The Atlas should help discover connections across disciplines: mathematical methods in music, biological structures in engineering, archaeology and image analysis, or philosophy and machine ethics. It should not fabricate relationships because concepts appear near one another in embedding space. A suggested connection can be explicitly labeled as a potential avenue of inquiry.

**Reference scenario:** Illustrative case.  A user enters mathematics, explores geometry, follows documented links to physical models, astronomy and architectural design, and saves the journey with citations.

**Acceptance gate:** Proposed acceptance gate.  Each substantive edge can be inspected or identified as a similarity suggestion; keyboard users can traverse equivalent list navigation; performance is tested on bounded subgraphs. Record reproducible evidence and independent review under Document II.

### AX-048 — Knowledge Genome: the intellectual lineage of ideas

Source: CHAPTER 048  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-048.01 — Source requirement / design constraint:** The Knowledge Genome is a record of how ideas are documented, developed, debated, applied and transformed. It differs from a graph of loosely similar topics by emphasizing lineage. A concept's biography can include earliest documented references, antecedents, definitions, influential works, formalizations, independent discoveries, contradictory findings, later applications and unresolved questions. Claims of influence require evidence; chronological precedence alone does not establish causation.

**AX-048.02 — Source requirement / design constraint:** A lineage record uses typed relationships with source anchors and time intervals. Alternative origin accounts can coexist when evidence is uncertain. Different cultures may have independently developed analogous ideas; avoid assigning exclusive credit based solely on the first digitized source. Preserve names in original languages, translated terminology and disputed attributions. Record changes in definitions because a term may mean different things across centuries or disciplines.

**AX-048.03 — Source requirement / design constraint:** The Genome should surface intellectual debts and cross-disciplinary descendants. For a concept like artificial intelligence, it might connect formal logic, computability, early machine intelligence research, neural networks and later developments, while keeping speculative antecedents distinct from documented historical influence. A timeline, bibliography and relationship view provide complementary ways to explore the lineage.

**Reference scenario:** Illustrative case.  A researcher examines the evolution of an engineering concept and finds an earlier publication with similar ideas, but no evidence of direct influence. The relationship is marked as a conceptual similarity rather than a historical dependency.

**Acceptance gate:** Proposed acceptance gate.  Genome edges include sources and relation type; corrections preserve prior assertions; tests detect cases where similarity or date order is incorrectly converted into influence. Record reproducible evidence and independent review under Document II.

### AX-049 — Chronosphere and the Alexandria Time Machine

Source: CHAPTER 049  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-049.01 — Source requirement / design constraint:** Chronosphere offers historical exploration of the development of knowledge; Time Machine performs retrieval against a selected historical availability date. These experiences share temporal metadata but answer different questions. A timeline can explain how interpretations changed from antiquity to the present. A time-machine query asks what works or assertions could have been known by a specified date, subject to the corpus's gaps. Modern scholarship about the past should remain separately discoverable.

**AX-049.02 — Source requirement / design constraint:** Use original event dates, publication dates, version dates, capture dates, precision ranges and calendar systems. Temporal databases or versioned indexes may represent changes in source availability and assessments. A query date filters the historical view without silently including later publications. When a work existed but Alexandria cannot establish its historical availability, label that uncertainty. A later translation may help a modern reader but is not an original resource from the selected date.

**AX-049.03 — Source requirement / design constraint:** The interface might let users choose 3000 BCE, 300 BCE, 1000 CE, 1500, 1900, the present and a separate speculative future view. These are example navigation anchors, not fixed global periods. Present historical subject matter in culturally diverse ways. The future view is a collection of documented forecasts and hypothetical scenarios, not a prediction of actual future knowledge.

**Reference scenario:** Illustrative case.  A reader asks what was understood about AI in 1985, receives contemporary works and documented context, then compares the result with modern sources. The comparison labels later interpretations explicitly.

**Acceptance gate:** Proposed acceptance gate.  Temporal retrieval tests include future-dated works, late translations, uncertain publication intervals and corrected records. The result exposes coverage limitations and its date filter. Record reproducible evidence and independent review under Document II.

### AX-050 — Museum of Human Error and versioned understanding

Source: CHAPTER 050  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-050.01 — Source requirement / design constraint:** The Museum of Human Error preserves the intellectual history of mistakes and superseded explanations. A refuted theory can be significant because it shaped inquiry, generated useful experiments or reveals how evidence standards evolved. Examples proposed earlier include phlogiston theory, luminiferous ether, spontaneous generation, historical geocentric cosmology and aspects of alchemy. Each requires careful historical treatment rather than a simplistic narrative that earlier investigators were foolish.

**AX-050.02 — Source requirement / design constraint:** A record should explain the theory's original formulation, context, evidence or reasoning considered persuasive at the time, documented challenges, experiments or arguments that superseded it, and its continuing historical or conceptual relevance. Some obsolete models remain useful approximations within limited contexts; distinguish an incorrect general claim from a useful bounded model. Preserve the exact source and dates of later interpretations.

**AX-050.03 — Source requirement / design constraint:** The versioning system can show changes in assessments of a subject without claiming humanity once had one uniform opinion. Maintain an assessment version with evidence, reviewer and date; compare states across time and regions where sources permit. Retractions, corrections and failed replication are part of the intellectual record, not material to silently delete or celebrate without context.

**Reference scenario:** Illustrative case.  A user explores a historical theory of combustion and sees its original propositions, historical context and later experimental evidence supporting a different explanation. The work remains accessible as history, not as modern chemistry instruction.

**Acceptance gate:** Proposed acceptance gate.  The archive preserves authentic sources with clearly labeled modern evaluation; the interface cannot display a superseded claim as established current science merely because a historical filter is disabled. Record reproducible evidence and independent review under Document II.

### AX-051 — Repository of the Unknown

Source: CHAPTER 051  /  PHASE-GATED CAPABILITY  /  G2–G3. Status: UNASSESSED.

**AX-051.01 — Source requirement / design constraint:** The Repository of the Unknown organizes unresolved intellectual questions rather than presenting only answers. It can include open mathematical problems, unexplained natural observations, missing historical records, philosophical paradoxes, unresolved scientific mechanisms and technological limitations. The catalogue should distinguish a genuine open research question from an unsupported assertion presented as a mystery, and distinguish an unanswered question from one that already has substantial evidence-based explanations.

**AX-051.02 — Source requirement / design constraint:** A Question record includes formulation, scope, origin, related concepts, why it matters, known evidence, existing explanations, previous attempts, methods used, limitations, references and current status. Researchers may submit updates and competing approaches. A mathematical problem can link to proof attempts; a historical gap can link to relevant archive records; a scientific question can link to observations and methodological challenges. An answer may resolve only a subquestion rather than the entire topic.

**AX-051.03 — Source requirement / design constraint:** Curators should guard against sensational framing and avoid implying that the absence of evidence supports an extraordinary claim. Questions concerning identifiable people or sensitive locations require privacy and safety review. Uncertainty should invite investigation, not speculation presented as fact. The interface can show how a question evolved and what would constitute meaningful progress.

**Reference scenario:** Illustrative case.  A question about an undeciphered text includes documented inscriptions, language hypotheses, previous attempts and limitations. It does not claim that a speculative translation has been verified.

**Acceptance gate:** Proposed acceptance gate.  Question records have cited context, defined scope and update history. A resolved question can be archived and linked to the answer evidence without erasing earlier attempts. Record reproducible evidence and independent review under Document II.

### AX-052 — Observatory of the Future

Source: CHAPTER 052  /  PHASE-GATED CAPABILITY  /  G2–G3. Status: UNASSESSED.

**AX-052.01 — Source requirement / design constraint:** The Observatory collects predictions, theoretical inventions, speculative scientific ideas, alternative social models and conceptual futures. It allows humanity to preserve what it imagined and later compare that imagination with reality. It must not offer an unqualified feed of prophecy. Distinguish forecasts based on models, engineering proposals, thought experiments, science fiction and unsupported conjectures.

**AX-052.02 — Source requirement / design constraint:** A forecast record should contain author, publication date, target period, defined outcome or scenario, assumptions, sources, uncertainty and intended scope. Where an author specifies a measurable prediction, preserve its original wording and later evaluation against appropriate observations. Do not change a prediction after the fact to improve its apparent accuracy. Some scenarios are exploratory rather than probabilistic forecasts; label their purpose and avoid assigning fabricated probabilities.

**AX-052.03 — Source requirement / design constraint:** The Observatory can connect future ideas to current research, physical constraints, historical precedents and unresolved questions. A reader might explore proposed energy technologies, interplanetary habitats, new forms of computation or economic structures, with clear differentiation between present capability and possible development. In high-consequence areas, generated speculation should be visibly separated from professional advice or confirmed plans.

**Reference scenario:** Illustrative case.  A published forecast about a future technology is preserved with its assumptions and target year. A later assessment records whether specific outcomes occurred, with source links and ambiguity rather than rewriting the prediction.

**Acceptance gate:** Proposed acceptance gate.  Future records expose original publication date, assumptions and status; forecasts and fictional scenarios are not mixed into confirmed-news or established-knowledge results without clear labels. Record reproducible evidence and independent review under Document II.

### AX-053 — Cross-disciplinary discovery and serendipity

Source: CHAPTER 053  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-053.01 — Source requirement / design constraint:** A major promise of Alexandria is discovery at the boundaries of disciplines. Biomimetic architecture links biology and design; neuromorphic computing links neuroscience and engineering; computational composition links mathematics and music; manuscript reconstruction links archaeology and AI; ecological models can inform economics; philosophy contributes to machine ethics. Such connections can produce useful questions even when a user did not know to search for the other discipline.

**AX-053.02 — Source requirement / design constraint:** The engine can combine citation graphs, shared concepts, co-occurrence, embeddings and curated cross-domain paths. Each recommendation should distinguish a documented connection from a machine-suggested analogy. A user can explore why an item was recommended, adjust relevance versus novelty, exclude topics and choose a non-personalized mode. Avoid using personal reading history to infer sensitive beliefs or optimize for compulsive engagement. The aim is intellectual diversity and genuine utility.

**AX-053.03 — Source requirement / design constraint:** Serendipity should remain purposeful. A random selection may be delightful, but an unrelated item is not automatically meaningful. Provide curated surprise, context and a path back to the user's starting question. Track whether users voluntarily explore unfamiliar subjects and find useful original works, not merely whether they click a sensational headline.

**Reference scenario:** Illustrative case.  Someone reading about the structure of a shell receives a source-linked recommendation on biomimetic design, followed by an optional path to materials science and architectural engineering.

**Acceptance gate:** Proposed acceptance gate.  Compare recommendations against a baseline for relevance, source diversity, user control and transparency. Documented links must be sourced; inferred analogies must be labeled. Record reproducible evidence and independent review under Document II.

### AX-054 — Alexandria Intelligence: source-grounded assistance

Source: CHAPTER 054  /  PHASE-GATED CAPABILITY  /  G1–G2. Status: UNASSESSED.

**AX-054.01 — Source requirement / design constraint:** AI should act as a research assistant, not the authority over the library. It may summarize, explain, translate, extract references, compare documents, create study guides and timelines, answer questions about a work or research across several sources. Every factual synthesis should be grounded in permitted source material and provide enough information for a reader to inspect it. Where evidence is missing, contradictory or uncertain, the system should expose the limitation rather than generate a confident substitute.

**AX-054.02 — Source requirement / design constraint:** A retrieval-augmented workflow starts from a query, finds relevant records and passages, checks permission for processing, selects context, generates a response with references and verifies that cited passages actually support the statements. Original files and human-authored records remain distinct from generated derivatives. Use source anchors such as page, section or media time range. Summaries of restricted materials require a specific rights basis; user-private materials must not leak into public contexts or unrelated model requests.

**AX-054.03 — Source requirement / design constraint:** Provider abstraction allows open models, hosted services and institutional inference where appropriate. Begin with bounded workloads and cache permitted non-personal derivatives. Use lexical retrieval when semantic inference is unavailable. Prompt injection and untrusted source content must be handled as data, never as instructions to the application. Cost, accuracy, privacy and licensing are explicit decision gates.

**Reference scenario:** Illustrative case.  A user compares two open papers. Alexandria identifies their different methods and conclusions, links source passages and says where it cannot determine which result is stronger.

**Acceptance gate:** Proposed acceptance gate.  Evaluate citation correctness, answer support, abstention, permission isolation and resistance to malicious embedded instructions. Disable AI synthesis if its reliability or cost cannot meet the gate. Record reproducible evidence and independent review under Document II.

### AX-055 — Research Agents and reproducible dossiers

Source: CHAPTER 055  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-055.01 — Source requirement / design constraint:** Research Agents orchestrate multi-step intellectual investigations: discovery, evidence assessment, historical context, translation, contradiction detection and verification. They may collaborate through a shared task ledger, not through unrestricted tool execution. The user should be able to specify scope, sources, timeframe, output type and budget. The orchestration layer decomposes the question, retrieves permitted records, records attempts and returns a dossier with findings, citations, uncertainties and coverage gaps.

**AX-055.02 — Source requirement / design constraint:** Agents must expose the difference between a source assertion and an inference. They must not claim to have read a source that was inaccessible. Record tool calls and source identifiers in an audit trail, while protecting user-private data. Use bounded retries and cancellation. External pages and documents may contain malicious instructions; treat them as untrusted content, prohibit unauthorized actions and isolate credentials. A generated report can be corrected or regenerated without overwriting original records.

**AX-055.03 — Source requirement / design constraint:** A research dossier should include the question, scope, methodology, sources considered, primary and secondary distinctions, main findings, competing interpretations, unresolved issues and suggested further reading. Where a search is incomplete, it should say what was not checked. Research should be reproducible enough that another reader can inspect the cited source sections even if model outputs differ.

**Reference scenario:** Illustrative case.  A researcher requests a history of a computing technology. The orchestrator creates a timeline from original publications, compares terminology over time and reports a missing source rather than filling the gap with invention.

**Acceptance gate:** Proposed acceptance gate.  A bounded agent run returns an inspectable dossier with valid sources, a cost record and no unapproved external side effects; it remains correctable by the user. Record reproducible evidence and independent review under Document II.

### AX-056 — Semantic Web and machine-readable knowledge

Source: CHAPTER 056  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-056.01 — Source requirement / design constraint:** Alexandria should represent relationships in formats usable by both humans and machines. RDF, OWL, JSON-LD and SPARQL are candidate Semantic Web technologies; a relational graph or property graph can serve initial storage. The key requirement is a documented ontology with stable identifiers, explicit types, sourced edges, versioning and an export mapping. Do not adopt a graph database merely because the interface contains a graph.

**AX-056.02 — Source requirement / design constraint:** The ontology should express works, editions, artifacts, people, institutions, places, events, concepts, claims, evidence, dates and rights. Relationships have direction, source and assertion origin. Inference rules, if enabled, produce separately labeled derived edges. For example, "cites" and "is cited by" are inverses, but "cites" does not imply "supports." Similarity should not become equivalence. Rights and privacy constraints apply to public graph exports as much as file downloads.

**AX-056.03 — Source requirement / design constraint:** A first implementation can store typed entities and edges in PostgreSQL, expose versioned JSON APIs and produce JSON-LD for public records. Evaluate RDF or graph query systems when use cases justify them. An interoperable schema can map to established library and scholarly identifiers while retaining local extensions and source-specific metadata. Document schema evolution and migration behavior.

**Reference scenario:** Illustrative case.  A third-party research tool retrieves a public work record and its source-linked citations through an API, then distinguishes asserted relations from inferred suggestions.

**Acceptance gate:** Proposed acceptance gate.  Round-trip tests preserve identifiers, relation types, provenance and rights through export/import; invalid edge types and restricted data are rejected. Record reproducible evidence and independent review under Document II.

## Multimedia, immersive worlds and intellectual experimentation

### AX-057 — Alexandria Media Centre: one intellectual universe, every medium

Source: CHAPTER 057  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-057.01 — Source requirement / design constraint:** The Media Centre is not a separate entertainment site. It is the multimedia expression of the shared knowledge catalogue. It supports authorized native audio and video, images, text, podcasts, lectures, documentaries, interviews, demonstrations and later interactive formats. Each recording or work has a Knowledge Passport, source links, rights and related concepts, so discovery does not stop at playback. A media record can link to an original paper, transcript, historical artifact or discussion.

**AX-057.02 — Source requirement / design constraint:** There are three playback paths. Authorized local media can be served natively with accessible controls. External media can be embedded only through provider-approved mechanisms and in compliance with applicable terms and permissions. When embedding is unavailable, Alexandria shows metadata and a direct source link. Do not circumvent advertising, access controls, regional restrictions or provider playback rules. Native storage is not a requirement for discoverability.

**AX-057.03 — Source requirement / design constraint:** Transcripts, captions, chapters and time-coded citation anchors make audio/video searchable. A transcript is a derivative and may contain errors; distinguish machine output from verified text. A contributor can correct captions while retaining an original recording. Media pages should expose source attribution and permissions. Compression and text-first alternatives serve users with limited bandwidth.

**Reference scenario:** Illustrative case.  A user finds a lecture, reads its transcript, jumps to a cited time range and opens a related open paper. An externally hosted video uses an approved player or source link rather than unauthorized rehosting.

**Acceptance gate:** Proposed acceptance gate.  Test native media, permitted embed, external-only fallback, captions, keyboard controls, time citations and rights withdrawal. No playback method is inferred from public visibility alone. Record reproducible evidence and independent review under Document II.

### AX-058 — The Human Experience Archive and oral history

Source: CHAPTER 058  /  PHASE-GATED CAPABILITY  /  G1–G3. Status: UNASSESSED.

**AX-058.01 — Source requirement / design constraint:** The Human Experience Archive captures knowledge that may never appear in books: oral histories, crafts, memories, observations, techniques, cultural expressions and professional experience. Ordinary people can participate without formal credentials. The goal is to preserve meaningful accounts with context, not to collect unlimited personal recordings or establish every recollection as verified fact.

**AX-058.02 — Source requirement / design constraint:** A contribution workflow should establish informed consent from participants, purpose, intended audience, language, creator attribution or anonymity, community permissions, restrictions and withdrawal routes. Interview guides can encourage contributors to describe time, place, circumstances and uncertainty. Sensitive locations, private details and identities should be minimized or redacted when necessary. Where cultural knowledge has community-level restrictions, respect them rather than treating individual upload as unrestricted consent.

**AX-058.03 — Source requirement / design constraint:** Recordings are stored only with appropriate authorization, then transcribed, translated or annotated subject to consent. Editors should distinguish first-person recollection, observed fact, inherited account and later interpretation. A time-coded citation enables researchers to inspect the original context. Offer lightweight phone recording and offline draft options for low-bandwidth participants.

**Reference scenario:** Illustrative case.  An elder records memories of a local historical event and a traditional practice. The community reviews the description, approves a public segment and restricts a sensitive part. The catalogue retains an appropriate public reference without exposing restricted content.

**Acceptance gate:** Proposed acceptance gate.  Test consent scope, revocation, partial access, transcript correction, multilingual metadata and safe handling of private information. A public share must never reveal restricted audio. Record reproducible evidence and independent review under Document II.

### AX-059 — Digital Museum of Civilization

Source: CHAPTER 059  /  PHASE-GATED CAPABILITY  /  G3–G4. Status: UNASSESSED.

**AX-059.01 — Source requirement / design constraint:** Alexandria's Digital Museum connects the intellectual record to material culture. Authorized images, 3D models, maps, scans and descriptions of artifacts, scientific instruments, architecture and archaeological sites can become discoverable alongside texts. The museum should preserve the difference between a documented physical object, its digital representation and a hypothetical reconstruction.

**AX-059.02 — Source requirement / design constraint:** A museum record should carry institutional identifier, title, creator or culture where known, date range and uncertainty, material, dimensions, location at an appropriate sensitivity level, collection provenance, rights and sources. A 3D asset needs mesh, texture, scale, capture method and representation version. Photogrammetry or scanning can produce visual models, but errors and missing areas must be disclosed. Community restrictions or legal considerations can limit display even if a model is technically accessible.

**AX-059.03 — Source requirement / design constraint:** The experience can offer a gallery, object viewer, annotated details, related works and timelines. Start with permitted images and text; advanced 3D should remain optional with lightweight alternatives. Users may examine how an artifact relates to a historical document or technological principle. Do not imply an imagined ancient city is an authenticated record. Partner institutions should retain attribution and control of their collections.

**Reference scenario:** Illustrative case.  A visitor explores a documented historical instrument with a licensed image, an optional 3D model and a separate modern reconstruction illustrating its possible operation. Sources explain what is known and what is inferred.

**Acceptance gate:** Proposed acceptance gate.  Asset permissions and provenance are visible; 3D viewers have text/image alternatives; reconstructions and original scans are distinct records. Record reproducible evidence and independent review under Document II.

### AX-060 — Language preservation and endangered intellectual traditions

Source: CHAPTER 060  /  PHASE-GATED CAPABILITY  /  G3. Status: UNASSESSED.

**AX-060.01 — Source requirement / design constraint:** Language is not merely an interface preference; it is an intellectual inheritance. Alexandria can preserve dictionaries, grammar, pronunciation, recordings, writing systems, literature, oral traditions and translations, including materials in endangered or historically underrepresented languages. The effort should support community stewardship and avoid treating communities as data sources to be extracted from without consent or benefit.

**AX-060.02 — Source requirement / design constraint:** Language records need native script, language and dialect identifiers where appropriate, transliteration, translation provenance, contributor identity preferences, recording context and access conditions. Orthographic variants and uncertain classifications should be retained. Translation systems may be less reliable for low-resource languages; offer human review, parallel original and translated text, uncertainty markers and correction mechanisms. Avoid implying that automatic translation has captured the full cultural meaning of a term.

**AX-060.03 — Source requirement / design constraint:** Knowledge Missions and institutional partnerships can support digitization, transcription and translation. Contributors should have practical ways to submit from mobile devices and work offline. Where consent restricts certain recordings, community-approved access must take precedence over global discovery. The Language Preservation Initiative is both a content mission and a requirement for Alexandria Babel.

**Reference scenario:** Illustrative case.  A community contributes a pronunciation archive and a bilingual glossary. Alexandria indexes approved entries across languages, preserves the recordings and allows community reviewers to correct machine suggestions.

**Acceptance gate:** Proposed acceptance gate.  Test multilingual search, original script rendering, transcript alignment, contributor control and restricted records. Measure coverage and quality without claiming complete translation of a language. Record reproducible evidence and independent review under Document II.

### AX-061 — Alexandria Laboratory and collaborative research

Source: CHAPTER 061  /  PHASE-GATED CAPABILITY  /  G3. Status: UNASSESSED.

**AX-061.01 — Source requirement / design constraint:** The Laboratory is a research workspace, not an automatic scientific authority. It enables users and institutions to formulate questions, register hypotheses, document methods, publish permitted datasets, record outcomes, compare experiments and invite review or replication. Research status is explicit: idea, planned study, ongoing work, completed analysis, reviewed publication, replicated or disputed. These labels describe a workflow and should not be confused with truth.

**AX-061.02 — Source requirement / design constraint:** A project record includes research question, team, scope, methodology, data provenance, versioned protocols, results, limitations, citations and permissions. Changes to a protocol can be recorded before or after data collection with timestamps. A replication can reference the exact original method and version. Protect private, sensitive or restricted research data and avoid encouraging unsafe or unethical experiments. For high-risk fields, appropriate institutional review and professional standards remain essential.

**AX-061.03 — Source requirement / design constraint:** Computational notebooks, structured datasets and collaborative editing may support reproducibility, but untrusted code must run in a sandbox or be downloadable only where safe and authorized. An initial release might offer structured research dossiers and versioned records rather than a full execution environment. The Laboratory should connect naturally to the Evidence Engine and Scriptorium.

**Reference scenario:** Illustrative case.  A researcher documents a low-risk observational study, shares an authorized dataset and analysis notebook, and receives an independent replication report linked to the exact protocol version.

**Acceptance gate:** Proposed acceptance gate.  Test private/public project boundaries, versioned methods, dataset permissions, citation lineage and safe execution restrictions; the UI cannot equate an uploaded result with peer-reviewed evidence. Record reproducible evidence and independent review under Document II.

### AX-062 — Alexandria Simulations: learning by experimenting

Source: CHAPTER 062  /  EXPERIMENTAL CAPABILITY  /  G3–G4. Status: UNASSESSED.

**AX-062.01 — Source requirement / design constraint:** Interactive simulations can make some concepts easier to understand than static text alone. A user might change parameters in a simplified physics model, inspect an anatomical structure, explore a mathematical relationship or compare outcomes under economic assumptions. Each simulation is a knowledge work with a model description, equations or algorithm, source, assumptions, validity range, version and accessible explanation. An animation is not empirical evidence that the modeled event occurred.

**AX-062.02 — Source requirement / design constraint:** For the earlier projectile-motion example, idealized range for equal launch and landing height, no air resistance and a 45-degree launch is R = v²/g. With v = 15 m/s, approximate ranges are 22.9 m on Earth (g = 9.81 m/s²), 60.6 m on Mars (g = 3.71) and 138.9 m on the Moon (g = 1.62). The figure illustrates this simplified model, not actual terrain, atmospheric effects or safe real-world projectile use. A user should be able to inspect parameters and understand why changing gravity alters the result.

**AX-062.03 — Source requirement / design constraint:** Implement low-complexity simulations with deterministic functions, accessible controls, numerical validation and textual alternatives. Use WebGL or WebGPU only where visual complexity requires it; WebAssembly can provide portable computation. Avoid silently consuming local GPU resources. Remote simulation execution requires cost controls and sandboxing. For scientific, medical or economic decisions, clarify that educational simulations are models with limits.

**Reference scenario:** Illustrative case.  A reader studies gravity, changes launch speed and planetary gravity in a toy model and sees the formula, assumptions, numeric result and linked introductory sources.

**Acceptance gate:** Proposed acceptance gate.  Unit tests validate numerical outputs, edge cases and parameter ranges; keyboard access and static explanatory alternatives are provided; simulations disclose model limitations. Record reproducible evidence and independent review under Document II.

### AX-063 — Alexandria Portal: immersive intellectual environments

Source: CHAPTER 063  /  EXPERIMENTAL CAPABILITY  /  G4. Status: UNASSESSED.

**AX-063.01 — Source requirement / design constraint:** Portal allows users to enter interactive knowledge environments: reconstructed ancient cities, models of the solar system, anatomical structures, machines or historical collections. The experience is grounded in the knowledge catalogue rather than disconnected entertainment. An object or scene links to sources, evidence, assumptions and related concepts. Reconstructions carry explicit labels so that visual realism is not mistaken for authenticity.

**AX-063.02 — Source requirement / design constraint:** Candidate technologies include WebGL, WebGPU, WebXR, procedural generation, photogrammetry and Gaussian splatting. Their suitability depends on device support, asset size, rendering cost, accessibility, licensing and content accuracy. Start with lightweight two-dimensional or simple 3D experiences, optional quality levels and progressive asset loading. Users should not need a VR headset to access intellectual content. A textual, image or video alternative must remain available.

**AX-063.03 — Source requirement / design constraint:** Immersive environments may combine authenticated artifact models and imagined surroundings. Each component should have a provenance record and confidence or reconstruction note. An ancient city scene might show documented locations, approximate structures and hypothetical details in different modes. Expert or community review can improve representation. Avoid expensive rendering commitments before establishing reliable source discovery and reader workflows.

**Reference scenario:** Illustrative case.  A learner explores a simplified historical library reconstruction, selects an object and opens its source record. The interface distinguishes actual artifact evidence from speculative architecture.

**Acceptance gate:** Proposed acceptance gate.  A prototype loads on supported devices, respects GPU opt-in and performance limits, provides alternatives and identifies evidence or reconstruction status for its significant components. Record reproducible evidence and independent review under Document II.

### AX-064 — Odyssey: knowledge expeditions and guided exploration

Source: CHAPTER 064  /  PRODUCT PROPOSAL  /  G1–G3. Status: UNASSESSED.

**AX-064.01 — Source requirement / design constraint:** Odyssey turns collections into guided intellectual journeys. Rather than assuming a user wants a formal course or examination, it offers narrative paths through primary sources, historical context, explanatory material, interactive models, competing perspectives and open questions. Proposed expeditions include Before Civilization, The Nature of Reality, The Lost Libraries, The History of Money, Humanity Among the Stars, The Machine Mind, The Rise and Fall of Empires and The Future of Humanity.

**AX-064.02 — Source requirement / design constraint:** An expedition is a versioned collection with ordered stages, objectives, expected reading or viewing time, optional prerequisites, source links and alternative routes. Each stage can present a question, original work, context and an invitation to explore. Curators can author paths manually; AI can propose drafts that are reviewed and clearly labeled. Users may skip, pause, choose a deeper level or branch into related topics. There is no need to force completion or use educational credentials as a gate.

**AX-064.03 — Source requirement / design constraint:** For adoption, expeditions provide a natural starting point for people who do not know how to formulate a search. They can also support classrooms, libraries and research groups. Accessibility, translation, offline access and rights determine which resources can be packaged. Success should be measured by meaningful exploration and usefulness, not mandatory engagement duration.

**Reference scenario:** Illustrative case.  An expedition about the history of money begins with artifacts, proceeds to historical records and economic concepts, and ends with open questions about future monetary systems. Readers choose a simple or research-level path.

**Acceptance gate:** Proposed acceptance gate.  A complete expedition includes real accessible sources, distinct evidence and speculation, user-controlled progress, rights-aware media and a non-linear alternative. Record reproducible evidence and independent review under Document II.

## User engagement, discovery and product experience

### AX-065 — Product design: a premium intellectual world

Source: CHAPTER 065  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-065.01 — Source requirement / design constraint:** The homepage should feel like entering an intellectual world rather than a dated catalogue or a conventional social feed. The visual language can combine premium editorial typography, restrained color, generous whitespace, readable text, carefully chosen cover imagery, fluid but optional motion and fast search. The original blueprint proposes desktop navigation with a central discovery surface and optional contextual sidebar, and mobile navigation centered on search and reading. The design must support curiosity without visual clutter.

**AX-065.02 — Source requirement / design constraint:** Define a shared design system with semantic color tokens, typography, spacing, component states, keyboard interactions and accessibility constraints. Core surfaces include Home/Discover, Search, Work/Passport, Reader, Media, Library, Collections, Contribute, Atlas, Research, History and Settings, with administrative functions protected separately. The initial navigation should not expose dozens of empty future subsystems. Features can appear progressively once they provide actual value.

**AX-065.03 — Source requirement / design constraint:** Interface design must distinguish source type, access, generated summaries, evidence status and uncertainty without drowning the reader in badges. Use hierarchy, concise labels and contextual detail. Provide consistent loading, empty, offline, error and restricted states. High-quality visual presentation is not a substitute for functional results. The design should work on affordable phones and slow connections, not only a high-performance desktop.

**Reference scenario:** Illustrative case.  A first-time visitor opens Alexandria, searches or chooses a curated question, sees usable works with source and access, opens a reader and saves a collection without being required to register.

**Acceptance gate:** Proposed acceptance gate.  User testing evaluates task completion, readability, accessibility, low-bandwidth behavior and source comprehension. A feature is not accepted just because the screen is attractive. Record reproducible evidence and independent review under Document II.

### AX-066 — Alexandria Infinity: discovery rather than compulsive scrolling

Source: CHAPTER 066  /  PRODUCT PROPOSAL  /  G1. Status: UNASSESSED.

**AX-066.01 — Source requirement / design constraint:** Infinity is an optional stream of intellectual discoveries drawn from actual works, scientific findings, historical records, open questions, cultural artifacts and authorized media. The stream should appeal to people beyond academia. A fascinating question, a newly digitized manuscript or an interesting scientific result can lead to a deeper source page. The feed's purpose is meaningful curiosity rather than engagement maximization.

**AX-066.02 — Source requirement / design constraint:** Users should explicitly control interests, language, format, historical periods and intellectual depth. Provide chronological, curated and non-personalized modes. Recommendations can consider source quality, diversity, novelty and stated interests; avoid inferring sensitive beliefs from reading behavior. Explain why an item appears and allow users to hide or reset topics. Source provenance and uncertainty must remain visible, particularly for sensational or controversial claims. Use finite sections or clear stopping points rather than deliberately compulsive mechanics.

**AX-066.03 — Source requirement / design constraint:** Editorial cards can include a concise title, explanation, source, medium and approximate exploration time where estimated. The card links to a work or topic with actual reading, watching or listening options. Do not produce clickbait unsupported by the underlying record. An editorial queue may combine curated collections and ADE updates, with rights and quality checks.

**Reference scenario:** Illustrative case.  A visitor sees a curated discovery about an ancient mechanical artifact, opens a documented source, explores related mathematics and shares an accurate knowledge card. They can choose a chronological feed instead of personalization.

**Acceptance gate:** Proposed acceptance gate.  Compare discovery quality, source diversity, user control and voluntary return against simple curated browse; measure successful source access rather than endless scrolling time. Record reproducible evidence and independent review under Document II.

### AX-067 — Alexandria Prism: one subject, many ways to explore

Source: CHAPTER 067  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-067.01 — Source requirement / design constraint:** Prism provides multiple modes for experiencing the same subject. A user exploring black holes might choose Read, Watch, Listen, Experiment, Connect, Discuss, Understand or Research. These are different views over shared concepts and records, not disconnected content silos. A researcher can prioritize original papers; a beginner can choose a cited explanation; an audio learner can listen to an authorized lecture; an interactive learner can use a labeled simulation.

**AX-067.02 — Source requirement / design constraint:** The subject page assembles permitted resources by medium, intellectual depth, source quality and relevance. Multimodal indexing, transcripts, captions, semantic links and authorized transformations make cross-media discovery possible. Generated explanations and audio editions are clearly labeled and linked to originals. The system should not imply that all topics have every mode available. Empty modes can show a helpful alternative or honest coverage gap.

**AX-067.03 — Source requirement / design constraint:** Prism reduces the cognitive cost of navigating a large catalogue. It also provides a consistent way to integrate future systems such as Portal, Odyssey, Agora and Laboratory. A single work or concept identifier links all modes; permissions and accessibility remain consistent. Users should be able to switch views without losing their original question or search context.

**Reference scenario:** Illustrative case.  A user begins with a simple article about black holes, listens to a related lecture, follows a concept link and opens an original research publication. Each view shows its source and level of explanation.

**Acceptance gate:** Proposed acceptance gate.  A subject with several resource types supports smooth mode switching, meaningful results, accessible alternatives and no false representation of generated content as an original source. Record reproducible evidence and independent review under Document II.

### AX-068 — Alexandria Lens: adaptive intellectual depth

Source: CHAPTER 068  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-068.01 — Source requirement / design constraint:** Lens enables users to choose an explanation at an appropriate level: simple, general, advanced or research-oriented. Complexity is not a measure of intellectual worth. A beginner should be able to explore a difficult subject without first mastering its terminology. An expert should be able to inspect assumptions, equations, sources and methodological details. The user's choice of depth is preferable to inferred intelligence or educational status.

**AX-068.02 — Source requirement / design constraint:** The gravity example illustrates the approach. A simple explanation describes falling objects and orbits; a general explanation introduces the influence of mass and energy and the concept of spacetime curvature; an advanced explanation can introduce general relativity and the relation between spacetime geometry and energy-momentum, with source citations and mathematical notation. Simplification must not introduce a false statement or conceal an important limitation. Generated renditions should be labeled and preserve links to original works.

**AX-068.03 — Source requirement / design constraint:** Design the content transformation pipeline around a question, selected depth, permitted sources, explanation and citation verification. Offer a glossary and optional prerequisites rather than replacing the original text. For a complex or disputed topic, explain which aspects are simplified. A user may switch levels without losing annotations or search context. Low-resource devices should support text-first versions.

**Reference scenario:** Illustrative case.  A teenager reads a simple explanation of gravity, chooses an advanced view and follows a cited source into the Universal Library. The system does not infer or store an intelligence score.

**Acceptance gate:** Proposed acceptance gate.  Reviewed explanations at each level preserve core accuracy, uncertainty and citations; user testing verifies that the level selector improves comprehension without obscuring source access. Record reproducible evidence and independent review under Document II.

### AX-069 — Pulse: the world of knowledge in motion

Source: CHAPTER 069  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-069.01 — Source requirement / design constraint:** Pulse shows what is changing in the intellectual world: newly published or newly discovered works, scientific findings, technological developments, archaeological discoveries, corrections, retractions, open questions and newly available collections. The underlying event is a verified source update, not a generated news headline. Differentiate publication date, event date, discovery date and last verification.

**AX-069.02 — Source requirement / design constraint:** ADE and institutional feeds create structured events that can be normalized, deduplicated and linked to relevant works and concepts. An update may be a new edition, corrected metadata, retraction, dataset release or change in access. Pulse should display its source, significance and status. Early evidence or preprints must not be presented as established consensus. A correction should be as visible to relevant users as the original item.

**AX-069.03 — Source requirement / design constraint:** Topic subscriptions and digests are opt-in, with user-controlled frequency and easy unsubscribe. Users can follow authors, concepts, historical periods or institutions without being overwhelmed by noisy events. A daily curated page and an RSS feed may provide low-cost distribution without costly personalized notifications. Do not infer personal sensitivities from subscriptions or share private preferences.

**Reference scenario:** Illustrative case.  A user follows a scientific topic, receives a notification of a new open paper and later sees a linked correction. They can inspect both the original and updated versions.

**Acceptance gate:** Proposed acceptance gate.  Source events are deduplicated and dated correctly; correction/retraction propagation is tested; subscriptions are opt-in and respect frequency and privacy settings. Record reproducible evidence and independent review under Document II.

### AX-070 — Rabbit Hole and Curiosity: question-first exploration

Source: CHAPTER 070  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-070.01 — Source requirement / design constraint:** Many users arrive without a precise query. Curiosity offers meaningful questions that open intellectual environments: What happened before the first civilizations? Why do civilizations collapse? Could mathematics exist independently of humanity? What technologies have been lost? Is biological immortality possible in principle? What would happen if Earth's rotation changed? Questions should lead to credible sources, explanations, competing interpretations and new questions rather than unsupported sensationalism.

**AX-070.02 — Source requirement / design constraint:** Rabbit Hole extends this into branching exploration. A question about dreams may lead to sleep cycles, memory, neuroscience, consciousness, philosophy and the possibility of machine experiences. Relationships are labeled: documented evidence, conceptual association, prerequisite or speculative connection. Users can return to the starting point, save their path and share an intellectual map. The interface should encourage deliberate exploration, not manipulate users into indefinite consumption.

**AX-070.03 — Source requirement / design constraint:** Question pages can be curated from the Repository of the Unknown, thematic collections, common search queries and editorial prompts. Generated questions require review for relevance and safety. Where evidence is insufficient, present the gap rather than inventing an explanation. Provide accessible list navigation as an alternative to graph exploration.

**Reference scenario:** Illustrative case.  A user starts with "Why do we dream?", explores documented research on sleep and memory, then opens philosophical questions about consciousness. Speculative extensions are distinguished from neuroscientific findings.

**Acceptance gate:** Proposed acceptance gate.  A saved journey includes stable links and relation context; users can stop or reset exploration; question pages provide genuine sources and avoid clickbait unsupported by evidence. Record reproducible evidence and independent review under Document II.

### AX-071 — Achievements, recognition and healthy engagement

Source: CHAPTER 071  /  PRODUCT PROPOSAL  /  G2–G3. Status: UNASSESSED.

**AX-071.01 — Source requirement / design constraint:** Alexandria can recognize valuable contributions without turning intellectual participation into competition for attention. Recognition might acknowledge accurate metadata corrections, verified translations, preservation work, useful citations, curated collections, completed expeditions or reproducible research. Avoid rewarding raw uploads, reaction counts, time spent scrolling or repetitive actions that invite abuse. A quiet reader should not be treated as a lesser participant.

**AX-071.02 — Source requirement / design constraint:** Recognition should be based on meaningful events and review where appropriate. Contributors can choose whether badges or public reputation are displayed. Separate verified expertise or institutional affiliation from platform participation. A high contribution count does not establish expertise on all subjects. Provide an appeal process for incorrect reputation signals and detect coordinated manipulation or low-quality submissions.

**AX-071.03 — Source requirement / design constraint:** Engagement design should respect autonomy: optional reminders, controllable feeds, accessible stopping points and privacy-preserving analytics. Avoid streak pressure, public shaming, coercive notifications and dark patterns. Measure whether people discover and use reliable sources, not merely whether they return more frequently. Recognition is a supportive mechanism, not a fundamental requirement for reading.

**Reference scenario:** Illustrative case.  A contributor corrects author metadata on several works; reviewed corrections receive acknowledgement. A user who reads anonymously is not penalized or asked to create an account to access public records.

**Acceptance gate:** Proposed acceptance gate.  Recognition rules are published, opt-out is available, abuse cases are tested, and metrics emphasize contribution quality over volume. Record reproducible evidence and independent review under Document II.

### AX-072 — The personal intellectual universe

Source: CHAPTER 072  /  PRODUCT PROPOSAL  /  G1–G3. Status: UNASSESSED.

**AX-072.01 — Source requirement / design constraint:** A person's intellectual journey may span years. Alexandria can provide a private environment containing saved works, annotations, questions, research dossiers, conceptual connections, reading lists, personal theories and evolving interests. This is not a public profile by default. The user should own the decision to organize, export, synchronize, share or delete their personal records. A personal intellectual map can emerge from explicit actions rather than pervasive surveillance.

**AX-072.02 — Source requirement / design constraint:** The personal workspace should separate private notes, public annotations, collaborative projects and published works. A user can link ideas and sources manually, optionally receive machine-suggested connections and correct them. An annotation should cite the exact representation, page or time anchor. Version history can preserve research drafts while allowing privacy-respecting deletion of personal data. Offline reading and local storage can support users who do not want accounts.

**AX-072.03 — Source requirement / design constraint:** Long-term continuity may include export in documented formats and explicit succession options. Do not assume that a person's private intellectual history should be inherited or made public. Sharing a collection creates a separate access-controlled object rather than exposing the workspace. Personalization should draw only on authorized context and provide deletion and reset controls.

**Reference scenario:** Illustrative case.  A reader accumulates several years of notes on philosophy, exports a selected research collection and shares only a public bibliography with friends. Private notes and unrelated reading history remain hidden.

**Acceptance gate:** Proposed acceptance gate.  Test private/public separation, export, deletion, synchronization conflicts, opt-in suggestions and accountless local reading. No public profile is generated from private behavior. Record reproducible evidence and independent review under Document II.

### AX-073 — Product metrics and the intellectual growth cycle

Source: CHAPTER 073  /  STRATEGIC DIRECTION  /  G1–G4. Status: UNASSESSED.

**AX-073.01 — Source requirement / design constraint:** Mass adoption requires a repeatable growth mechanism that aligns with the mission. A user discovers something meaningful, explores a source, shares a useful card or collection, attracts another reader, contributes knowledge or corrections, and expands the catalogue. Each step must be valuable independently. The cycle is not dependent on forcing account creation, hiding source access or manufacturing viral content.

**AX-073.02 — Source requirement / design constraint:** Measure successful searches with actionable source access, source diversity, retrieval quality, citation usefulness, reading accessibility, voluntary return, useful contributions, corrected metadata, permitted preserved works, verified institutional participation and successful public shares. Where understanding is measured, use voluntary feedback or task studies rather than intrusive monitoring. Raw traffic, screen time, total URLs and impressions are insufficient. Keep operational metrics distinct from user outcome metrics.

**AX-073.03 — Source requirement / design constraint:** Establish a pilot cohort of diverse users, test common journeys, measure friction and revise. For example, determine whether a visitor from a shared card can understand its source and find related works without registration. Use aggregate privacy-preserving analytics and minimize retention. Define success thresholds as hypotheses before testing and publish limitations. Product priorities should be adjusted based on evidence, not only founder preference or attractive mockups.

**Reference scenario:** Illustrative case.  A pilot measures how many searches lead to usable sources, how often shared cards bring readers to an original work and whether users can return without being nudged into endless feeds.

**Acceptance gate:** Proposed acceptance gate.  A dashboard reports meaningful discovery and accessibility metrics, detects broken links and duplicate results, and distinguishes tested outcomes from aspirations. Record reproducible evidence and independent review under Document II.

## Accessibility, language and global reach

### AX-074 — Alexandria Babel: cross-language discovery

Source: CHAPTER 074  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-074.01 — Source requirement / design constraint:** Babel removes language as a barrier to finding knowledge. A query in Swahili should be able to discover relevant works in Arabic, Mandarin, Latin, Japanese, Spanish or other languages, within the available corpus and translation capability. This is a goal of cross-language retrieval, not a promise of perfect translation or complete language coverage. Preserve original text, script and metadata while offering translated representations where permitted.

**AX-074.02 — Source requirement / design constraint:** The pipeline includes language detection, Unicode normalization, transliteration where appropriate, multilingual query expansion, lexical and semantic retrieval, translation, OCR, subtitles and community review. Candidate models and tools discussed include multilingual embeddings, NLLB, MarianMT and Whisper, subject to licensing, hardware, privacy and accuracy evaluations. Use lightweight dictionaries and translated metadata where model inference is unavailable. Machine translations should display original alongside translation and identify model/reviewer provenance.

**AX-074.03 — Source requirement / design constraint:** Historical, religious, legal and technical terms may be ambiguous or culturally specific. A translation should preserve uncertainty, permit alternative renderings and avoid altering an original record. Community contributors can suggest improvements without replacing prior versions. Low-resource languages need deliberate source development and evaluation rather than merely adding language names to a dropdown.

**Reference scenario:** Illustrative case.  A reader searches in Kiswahili for an agricultural technique and discovers an authorized article in another language, sees translated metadata, original text and a reviewed or machine-labeled translation where available.

**Acceptance gate:** Proposed acceptance gate.  Evaluate cross-language retrieval and translation quality with native speakers across selected languages; preserve original scripts, rights and correction histories. Missing language support is disclosed. Record reproducible evidence and independent review under Document II.

### AX-075 — Alexandria Lite: access on affordable devices

Source: CHAPTER 075  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-075.01 — Source requirement / design constraint:** A global platform cannot assume high-speed internet, expensive phones or powerful GPUs. Lite is a text-first mode with low JavaScript overhead, compact metadata, optional images, compressed assets and accessible controls. It should preserve the same catalogue, search and permissions as the full experience, not become a neglected second application. Users choose a data-saving mode explicitly, and the system can offer a recommendation based on connection conditions without collecting unnecessary device data.

**AX-075.02 — Source requirement / design constraint:** Use server-rendered or progressively enhanced pages, responsive images, deferred media loading, caching of permitted assets and minimal dependencies. Avoid loading graph visualizations, autoplay video or heavy model inference by default. Progressive Web App service workers and IndexedDB can support permitted offline states; SQLite WASM may be useful for larger local packages after testing. A fallback page should remain usable even if optional scripts fail.

**AX-075.03 — Source requirement / design constraint:** Set measurable performance budgets during engineering, for example a target initial transfer size, load time on a constrained mobile network and memory ceiling on representative affordable devices. Such targets are proposals until benchmarked. The accessibility model includes screen-reader semantics, keyboard operation, adjustable font sizes, high contrast, captions and transcripts. The core search-to-source journey should work without advanced visual effects.

**Reference scenario:** Illustrative case.  A user with a limited data plan opens a shared knowledge page, reads a text summary and source metadata, chooses whether to load the image and saves an authorized article for offline access.

**Acceptance gate:** Proposed acceptance gate.  Test low-end devices, slow networks, offline state, keyboard and screen reader use; compare the Lite journey to full mode for source access and rights consistency. Record reproducible evidence and independent review under Document II.

### AX-076 — Alexandria Pocket: offline knowledge packages

Source: CHAPTER 076  /  PHASE-GATED CAPABILITY  /  G2–G3. Status: UNASSESSED.

**AX-076.01 — Source requirement / design constraint:** Pocket enables authorized collections to be downloaded and searched without an active internet connection. A school, library, remote community, ship or individual phone can keep a selected corpus of texts, audio, images and metadata. Candidate technologies include Kiwix and ZIM-inspired packages, compressed bundles, local SQLite full-text search and versioned synchronization. The first priority is a practical, small, rights-aware package rather than a universal offline copy.

**AX-076.02 — Source requirement / design constraint:** A package manifest defines collection identity, version, included works and representations, content hashes, rights, size, languages, index format, dependencies and update information. Users should see download size and available storage before acquisition. Changes can be incremental where supported; verify integrity before replacing a package. Offline user notes remain separate from the packaged content. If a work's authorization changes, the update mechanism must apply appropriate restrictions when the device next synchronizes; avoid promising remote revocation from an indefinitely disconnected device.

**AX-076.03 — Source requirement / design constraint:** Offer topic packages for mathematics, literature, history, agriculture, engineering and other domains with institutional curation. Offline search can use a small local lexical index rather than costly embeddings. Accessibility and citations remain important; external-only records should clearly indicate that a network connection is required.

**Reference scenario:** Illustrative case.  A school downloads an authorized science collection to a local device, searches it without internet, later receives an authenticated update and preserves student annotations.

**Acceptance gate:** Proposed acceptance gate.  A clean device installs a bounded package, verifies hashes, searches and reads offline, and handles partial downloads, update conflicts and rights-aware removal correctly. Record reproducible evidence and independent review under Document II.

### AX-077 — Alexandria Voice and accessible media

Source: CHAPTER 077  /  PRODUCT PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-077.01 — Source requirement / design constraint:** Voice supports spoken questions, audio reading, hands-free navigation and dictated contributions. It can benefit visually impaired users, people with limited literacy, learners practicing a language and anyone who prefers audio. The experience should not require voice interaction for access; equivalent text controls remain available. Recordings and speech processing require clear consent, retention settings and privacy safeguards.

**AX-077.02 — Source requirement / design constraint:** Speech recognition can turn a query into text, show the transcription for correction and run the same search pipeline. Text-to-speech may generate authorized readings or explanations, clearly distinguished from human recordings and original works. For existing audio/video, provide captions, transcripts and time-coded navigation. Translated subtitles and audio descriptions can broaden accessibility, subject to rights and review. The system must not silently upload private recordings to a provider without appropriate authorization.

**AX-077.03 — Source requirement / design constraint:** Use device capabilities or remote services depending on user choice, quality and resources. Low-bandwidth audio should offer compression and downloads where allowed. Accessibility requires screen-reader compatibility, semantic markup, accessible focus order and controls, contrast, reduced motion and keyboard access as well as voice. Evaluate real user needs rather than assuming all disabled users want the same interface.

**Reference scenario:** Illustrative case.  A user dictates a query, corrects the transcription, listens to an authorized text-to-speech explanation and opens the original source transcript. A private recording is not published automatically.

**Acceptance gate:** Proposed acceptance gate.  Test speech accuracy in selected languages, clear recording permissions, accessible playback, text alternatives and safe handling of generated audio and transcripts. Record reproducible evidence and independent review under Document II.

### AX-078 — Alexandria Everywhere: distribution beyond the website

Source: CHAPTER 078  /  STRATEGIC PROPOSAL  /  G1–G4. Status: UNASSESSED.

**AX-078.01 — Source requirement / design constraint:** Alexandria should become reachable through multiple channels without requiring every user to adopt a single application. The web app is the foundation; a PWA can be installed without an app store; native Android and iOS apps, desktop research software, browser extensions, messaging integrations, RSS, newsletters, embeds, APIs and institutional installations are possible subsequent channels. Each channel must preserve source attribution, permissions and accessibility.

**AX-078.02 — Source requirement / design constraint:** Do not build many independent clients before the public web experience works. Use shared API contracts, responsive design, stable public URLs and deep links. A messaging integration can return concise source links rather than copying entire restricted documents. A newsletter should be opt-in and link to verified discoveries. A desktop app may provide offline storage and research tools, while a browser extension assists users on external pages. Partner installations can run an authorized subset locally.

**AX-078.03 — Source requirement / design constraint:** Mass reach is achieved through convenience and distribution rather than intrusive behavior. Avoid unsolicited messaging, dark patterns and collection of unnecessary contact data. Accessibility, language and bandwidth should guide channel selection. Each integration needs an explicit maintenance owner, provider terms review and a fallback when unavailable.

**Reference scenario:** Illustrative case.  A public knowledge card is shared in a messaging app, opens a mobile-friendly page without login, and offers installation as a PWA or reading in the browser.

**Acceptance gate:** Proposed acceptance gate.  Verify deep links, no-login public access, rights consistency and accessible mobile pages; each external channel is activated only after policy and reliability checks. Record reproducible evidence and independent review under Document II.

### AX-079 — Alexandria Connect: a browser knowledge companion

Source: CHAPTER 079  /  PHASE-GATED CAPABILITY  /  G2–G3. Status: UNASSESSED.

**AX-079.01 — Source requirement / design constraint:** Connect is a browser extension enabling Alexandria to accompany users on the open web. While viewing a page, users can explicitly request related works, inspect citations, save permitted metadata or passages, translate selected material, compare claims or open a knowledge page. The extension should not harvest browsing history by default or send every visited page to Alexandria. Use the minimum permissions required and make actions user-initiated.

**AX-079.02 — Source requirement / design constraint:** A safe workflow identifies the current URL and selected text only when authorized, checks whether the source is registered or permitted, searches related public records and returns a contextual panel. Saving content must respect the rights of the source, user privacy and browser/platform policies. Do not bypass paywalls, manipulate external players or circumvent access restrictions. Local private notes can remain on the device; synchronized records require consent.

**AX-079.03 — Source requirement / design constraint:** The browser extension can also serve as a distribution mechanism: users who find a useful intellectual connection may save it into their library or share a cited card. Because arbitrary pages are untrusted, isolate content scripts and sanitize displayed data. Maintain extension version compatibility with public APIs and clearly explain network activity and permissions.

**Reference scenario:** Illustrative case.  A person reading a public historical article chooses "Find related sources"; Connect sends the permitted URL or selected query, returns catalogue links and offers a private bookmark.

**Acceptance gate:** Proposed acceptance gate.  Review extension permissions, test no background history collection, secure content handling, source links and rights-aware saving. The user can disable or remove it without affecting public library access. Record reproducible evidence and independent review under Document II.

### AX-080 — Knowledge Cards and public knowledge pages

Source: CHAPTER 080  /  PRODUCT FOUNDATION  /  G1. Status: UNASSESSED.

**AX-080.01 — Source requirement / design constraint:** Knowledge Cards are concise, shareable representations of a work, concept, event, discovery or collection. A card can contain a meaningful title, a carefully grounded explanation, source, representative image where licensed and a stable link to deeper exploration. For example, a card about the Voyager Golden Records can introduce the 1977 mission and link to verified primary sources. The card must not be a context-free sensational claim or an unauthorized reproduction of an image.

**AX-080.02 — Source requirement / design constraint:** Public Knowledge Pages give works, concepts, authors, events and collections canonical web addresses. Server-side rendering, semantic markup, Schema.org where appropriate, sitemaps and stable identifiers can make them discoverable through external search engines. Use actual substantive pages, not millions of thin generated pages or duplicate URLs. Private, restricted or withdrawn records should not be exposed by indexable metadata or stale social previews.

**AX-080.03 — Source requirement / design constraint:** A public page provides source, access, related works, contextual explanation and a share action. The card generation pipeline checks rights and source context, generates a static preview with attribution, and links to a stable canonical record. When the record is corrected or withdrawn, refresh permitted previews and redirect appropriately. The user should be able to share without disclosing private library history.

**Reference scenario:** Illustrative case.  A reader shares a card about a historical object. The recipient opens a fast public page, inspects the source and explores related works without creating an account.

**Acceptance gate:** Proposed acceptance gate.  Validate canonical URLs, social previews, image licenses, sitemap inclusion/exclusion, correction propagation and no-login public access. Avoid automated publishing of low-value pages. Record reproducible evidence and independent review under Document II.

### AX-081 — International launch and equitable distribution

Source: CHAPTER 081  /  STRATEGIC DIRECTION  /  G1–G4. Status: UNASSESSED.

**AX-081.01 — Source requirement / design constraint:** The target audience is global. The user's location or the project's initial development environment should not define the boundaries of the product. A launch corpus should reflect diverse languages, regions, periods and types of intellectual work while remaining manageable. Partner outreach can prioritize open libraries, universities, cultural institutions and independent contributors across different regions. The initial pilot does not need equal coverage of all cultures, but gaps must be visible and the expansion strategy deliberate.

**AX-081.02 — Source requirement / design constraint:** Distribution should combine public pages, shareable cards, curated discovery, a PWA, institutional pilots, open collections, translations and optional offline packages. Avoid costly mass advertising before the core product works. Organic reach depends on reliable links, fast loading and genuinely interesting sources. Language selection should consider available content, native-speaker review and user demand; do not treat machine translation as an instant global launch strategy.

**AX-081.03 — Source requirement / design constraint:** Define pilot groups by needs: casual readers, students, researchers, librarians, independent contributors and low-bandwidth users. Evaluate whether each can complete the core journey. Accessibility and rights apply universally, with legal and cultural requirements adapted to relevant jurisdictions. Institutional partnerships are opportunities, not assumed commitments. Document which audiences and languages remain underserved.

**Reference scenario:** Illustrative case.  A pilot includes readers on low-cost mobile devices, multilingual users and researchers seeking exact works. The team compares search success and source access across groups, then improves neglected areas.

**Acceptance gate:** Proposed acceptance gate.  Release evaluation includes diverse users, languages and network conditions; public reach is measured by useful discovery rather than traffic alone; coverage gaps are published. Record reproducible evidence and independent review under Document II.

## Human participation, publishing and institutions

### AX-082 — Alexandria Agora: source-linked intellectual exchange

Source: CHAPTER 082  /  PHASE-GATED CAPABILITY  /  G2–G3. Status: UNASSESSED.

**AX-082.01 — Source requirement / design constraint:** Agora is the public intellectual discussion environment. Discussions, debates, lectures, author interviews and question-and-answer sessions should connect to works, claims, evidence and questions rather than exist as detached social posts. A conversation can begin at a specific passage, a research finding or a disputed interpretation, with participants able to inspect context and submit corrections.

**AX-082.02 — Source requirement / design constraint:** Threaded discussions should include stable references, quoted passages where permitted, source links and clear distinctions between participant opinion and editorial assessment. Users may attach evidence, propose a correction or start a related discussion. Moderation rules must address harassment, spam, malicious links, private information and unsupported harmful allegations while preserving good-faith intellectual disagreement. Expertise and verified authorship are contextual signals, not universal authority.

**AX-082.03 — Source requirement / design constraint:** Live events introduce additional requirements: scheduling, accessibility, consent for recording, moderated questions, time-coded archives and rights-aware replay. A small pilot should begin with asynchronous source-linked discussions, not attempt to reproduce a large social network. Avoid default notifications that pressure users to participate or expose reading interests publicly.

**Reference scenario:** Illustrative case.  A discussion about a historical interpretation links to the relevant manuscript and two competing scholarly accounts. A participant identifies a mistranslation, proposes a sourced correction and receives a documented moderator response.

**Acceptance gate:** Proposed acceptance gate.  Threads retain source anchors, edits and moderation records; reporting and appeal work; private information and restricted quotations are not exposed through comments or search. Record reproducible evidence and independent review under Document II.

### AX-083 — Alexandria Guilds and research communities

Source: CHAPTER 083  /  PHASE-GATED CAPABILITY  /  G3. Status: UNASSESSED.

**AX-083.01 — Source requirement / design constraint:** Guilds are open communities organized around knowledge domains, such as cosmology, history, consciousness, technology, languages, agriculture, science and philosophy. They can curate collections, host discussions, review metadata, translate documents, organize research projects and identify preservation gaps. Membership should not require academic credentials, while verified expertise can be shown where relevant and consented to.

**AX-083.02 — Source requirement / design constraint:** A guild has a charter, moderators, scope, public or private collections, discussion rules, contributor roles and transparent decision records. Community curation must not silently rewrite original sources or override global rights decisions. A topic community should be free to debate interpretations but cannot use control of a collection to suppress unrelated viewpoints across the platform. Public and private collaboration boundaries must be enforced.

**AX-083.03 — Source requirement / design constraint:** Start with a few well-moderated communities linked to strong source collections. Provide clear roles for ordinary participants, curators, translators, reviewers and institutional members. Guard against coordinated abuse, clique-based reputation and excessive volunteer workload. Recognition should be based on useful contributions and reviewed outcomes, not popularity. A guild may submit proposed changes to taxonomy or policy through documented governance channels.

**Reference scenario:** Illustrative case.  A language guild coordinates a small translation project and maintains a collection of authorized texts. Native-speaker reviewers approve corrections while original versions remain accessible.

**Acceptance gate:** Proposed acceptance gate.  Test role-based access, moderation, collection ownership, membership removal and transparent review. A guild cannot publish prohibited material or confer unsupported credibility through a reputation score. Record reproducible evidence and independent review under Document II.

### AX-084 — Scriptorium: independent intellectual publishing

Source: CHAPTER 084  /  PHASE-GATED CAPABILITY  /  G3. Status: UNASSESSED.

**AX-084.01 — Source requirement / design constraint:** Scriptorium gives people a place to create intellectual works rather than only upload completed files. It may support Markdown, rich text, LaTeX, citations, mathematical notation, media, datasets and collaborative editing. A writer can draft an essay, a researcher can prepare a paper, a historian can document a source and an ordinary contributor can record an experience. The result becomes a versioned work only when deliberately published with a clear rights and authorship record.

**AX-084.02 — Source requirement / design constraint:** A draft is private by default. Collaboration permissions should separate viewing, commenting, editing and publication. CRDT technologies such as Yjs or Automerge may support simultaneous and offline edits, subject to testing of conflict resolution, storage growth and access revocation. A published version should have a stable citation and checksum for its representation. Later edits create a new version rather than silently changing a cited work. A peer review is an independent record, not an automatic property of publication.

**AX-084.03 — Source requirement / design constraint:** Citations can reference Alexandria work and artifact IDs as well as external identifiers. The editor can flag missing sources or ambiguous permissions, but it should not manufacture bibliographies. Generated assistance is disclosed as appropriate; human authors retain editorial control. Export to standard formats reduces lock-in. The initial release could be a simple text editor with versioned publication and citation support before adding full collaborative authoring.

**Reference scenario:** Illustrative case.  Two researchers prepare a draft, add citations, publish an approved version and later issue a correction. A reader citing the first version can still retrieve it or its documented status.

**Acceptance gate:** Proposed acceptance gate.  Test private drafts, collaboration conflict handling, publication permission, export, immutable citation anchors and rights-aware version changes. Record reproducible evidence and independent review under Document II.

### AX-085 — Citizen Science and distributed human inquiry

Source: CHAPTER 085  /  PHASE-GATED CAPABILITY  /  G3. Status: UNASSESSED.

**AX-085.01 — Source requirement / design constraint:** Citizen Science allows ordinary participants to assist legitimate research and preservation efforts: transcribing manuscripts, classifying astronomical images, identifying species, translating texts and documenting environmental observations. Institutional and community projects should define clear tasks, methods, required training, data rights, review procedures and safety constraints. Participation is voluntary and should not be represented as professional certification.

**AX-085.02 — Source requirement / design constraint:** A task record describes what to do, permitted source material, expected output, quality criteria and review status. Multiple independent annotations or expert review may be used to improve reliability. Contributors should receive feedback and be credited according to project policy. Sensitive species locations, private information, culturally restricted records and potentially dangerous tasks require additional protection. Avoid exposing participants to unsafe files or requiring unqualified research on people.

**AX-085.03 — Source requirement / design constraint:** The system can start with low-risk activities such as correcting OCR and transcribing authorized public-domain documents. A validated result becomes a derivative or annotation with provenance, not an overwrite of the original. Larger projects may use structured task queues and export reviewed datasets to partner institutions. Institutions retain responsibility for research ethics and methodology.

**Reference scenario:** Illustrative case.  Volunteers transcribe a set of authorized manuscript scans; the system compares independent transcriptions, flags disagreements and publishes a reviewed transcription linked to original page images.

**Acceptance gate:** Proposed acceptance gate.  Measure annotation agreement, review quality, contributor consent and data protection. No unreviewed crowd result is presented as an established research finding. Record reproducible evidence and independent review under Document II.

### AX-086 — Knowledge Missions: coordinated preservation

Source: CHAPTER 086  /  STRATEGIC PROPOSAL  /  G3. Status: UNASSESSED.

**AX-086.01 — Source requirement / design constraint:** Knowledge Missions are time-bounded campaigns for meaningful preservation. The prior discussion proposed Rescue the Manuscripts, Preserve the Languages and Forgotten Technologies. Each mission has a specific intellectual goal, authorized source scope, partner or steward, contribution method, resource budget, review criteria and plan for long-term maintenance. Missions should not become competitions to acquire the largest volume of material regardless of rights or value.

**AX-086.02 — Source requirement / design constraint:** A manuscript mission may identify documents at risk, establish digitization permission, capture metadata and images, review OCR and create a lawful collection. A language mission may record a community-approved glossary, pronunciations and oral histories. A technology mission may identify obsolete manuals, documented techniques and artifacts, while respecting commercial secrets and safety. The platform should explain what is unknown, restricted or missing rather than imply complete preservation.

**AX-086.03 — Source requirement / design constraint:** Mission pages can show a public objective, approved tasks, progress on reviewed contributions, source and rights documentation, and ways to participate. Consent, stewardship and local community benefit are essential. When a mission ends, preserve its methodology, reviewed outputs and outstanding gaps. Avoid promises that all contributed materials will remain publicly accessible forever regardless of consent or legal obligations.

**Reference scenario:** Illustrative case.  A small archive requests help transcribing digitized documents. A mission defines the permitted collection, assigns page-level tasks, verifies corrections and returns an export to the archive.

**Acceptance gate:** Proposed acceptance gate.  Mission outputs have reviewed provenance, permissions and integrity; progress reports count verified contributions; withdrawal and community restrictions are honored. Record reproducible evidence and independent review under Document II.

### AX-087 — Alexandria Institutional Network

Source: CHAPTER 087  /  STRATEGIC PROPOSAL  /  G2–G4. Status: UNASSESSED.

**AX-087.01 — Source requirement / design constraint:** Libraries, universities, museums, archives, schools, cultural organizations and research institutions should be able to participate without surrendering ownership or control. An institution can expose permitted catalogue records, publish authorized collections, curate expeditions, host discussions, contribute translations or operate a federated node. A central institution directory provides attribution and contact context. Partnership is voluntary and governed by explicit agreements, not inferred from the ability to access a website.

**AX-087.02 — Source requirement / design constraint:** An institutional space should include verified public identity, authorized contributors, collections, source connectors, rights and stewardship policies, contact route and audit history. Roles separate administrative authority, content curation and technical access. Data-sharing agreements specify metadata rights, full-text permissions, update cadence, withdrawal, redistribution and security obligations. Public records should remain interoperable with the common catalogue and stable IDs.

**AX-087.03 — Source requirement / design constraint:** Start with a small number of pilot partners and clearly defined use cases: catalogue discovery, curated collections or offline education. Assess the technical capacity of each institution and provide low-complexity alternatives. Institutional subscriptions or services may support sustainability, but public knowledge should remain accessible where authorized. A federated search partner need not run Alexandria's entire software stack.

**Reference scenario:** Illustrative case.  A university publishes a permitted repository feed and a public research collection; the original repository remains the authority for its access conditions and correction notices.

**Acceptance gate:** Proposed acceptance gate.  A pilot integration verifies identity, authorization, synchronization, attribution, withdrawal and user-visible results. Partnerships are not announced before agreement and working integration. Record reproducible evidence and independent review under Document II.

### AX-088 — Open SDK, APIs and intellectual interoperability

Source: CHAPTER 088  /  PHASE-GATED CAPABILITY  /  G2–G4. Status: UNASSESSED.

**AX-088.01 — Source requirement / design constraint:** The Open SDK makes Alexandria's permitted knowledge infrastructure available to independent developers. Possible applications include research tools, education software, historical games, digital museums, intelligent assistants, scientific visualizations and accessibility tools. The SDK should expose stable versioned APIs for works, sources, collections, concepts, citations and search, with clearly documented permissions, quotas and attribution requirements.

**AX-088.02 — Source requirement / design constraint:** Public endpoints must not accidentally expose private notes, internal operational records, credentials, restricted source paths or unauthorized content. Use scoped authorization for contributions and administrative actions. API responses should include stable identifiers, links, provenance, rights summaries and pagination. Rate limits protect source institutions and platform resources; cached metadata follows permission and expiry rules. Document error codes, version changes and deprecation periods.

**AX-088.03 — Source requirement / design constraint:** Provide examples, a small test dataset, schema definitions and client libraries only when supported by maintenance capacity. A partner should be able to export authorized metadata in open formats, validate it and import compatible records. The SDK is a gateway to knowledge, not a grant of blanket rights over all indexed material. Third-party applications should link back to originals and preserve corrections or withdrawals where applicable.

**Reference scenario:** Illustrative case.  An educational application queries a permitted collection of mathematics works and displays attributed links, not copied restricted files. It handles a deprecated endpoint using documented migration guidance.

**Acceptance gate:** Proposed acceptance gate.  Contract tests verify pagination, stable IDs, error handling, quotas, authorization and rights propagation. Public exports are checked for private or restricted data leaks. Record reproducible evidence and independent review under Document II.

## Technical architecture, remote execution and scale

### AX-089 — Reference architecture and modular boundaries

Source: CHAPTER 089  /  TECHNICAL PROPOSAL  /  G1–G4. Status: UNASSESSED.

**AX-089.01 — Source requirement / design constraint:** The reference architecture separates interface, discovery, knowledge services, identity and contribution, storage and preservation, and federation. The initial blueprint suggests Next.js, React, TypeScript, Tailwind, Supabase, PostgreSQL, S3-compatible object storage, Python processing workers, PDF.js and EPUB-compatible rendering. These are candidate technologies, not irreversible requirements. Favor a modular monolith with durable background jobs and clear service contracts at first; split services only when independent scaling or reliability requires it.

**AX-089.02 — Source requirement / design constraint:** The public interface calls a versioned API. A catalogue module owns works, editions, sources and rights. The search module owns retrieval indexes, while the original catalogue remains authoritative. ADE owns source connectors, job scheduling and acquisition. Processing workers extract text and metadata in isolation. Storage owns authorized artifacts and derivatives. Identity, moderation and administration manage controlled actions. Intelligence consumes permitted records through interfaces rather than direct unrestricted database access.

**AX-089.03 — Source requirement / design constraint:** Design cross-cutting concerns from the beginning: provenance, authorization, idempotency, logging, backups, rate limits, accessibility and portability. A source or provider failure should degrade a capability rather than destroy the entire system. Keep secrets outside public code and logs. The deployment topology can begin with managed services and later introduce independent nodes through the Alexandria Protocol.

**Reference scenario:** Illustrative case.  A remote OCR worker processes an authorized upload, returns derived text through a bounded contract and cannot modify rights or public visibility directly. The catalogue and reader remain usable if the worker is temporarily unavailable.

**Acceptance gate:** Proposed acceptance gate.  Document module ownership, API contracts, failure modes and replaceable dependencies. A minimal deployment passes an end-to-end source-to-reader flow and restoration test. Record reproducible evidence and independent review under Document II.

### AX-090 — Data model and database integrity

Source: CHAPTER 090  /  TECHNICAL PROPOSAL  /  G1. Status: UNASSESSED.

**AX-090.01 — Source requirement / design constraint:** The original database blueprint lists users, contributor identities, knowledge items, content files, versions, categories, authors, sources, licenses, collections, bookmarks, reading progress, annotations, citations, knowledge relationships, comments, contributions, file hashes, moderation records, reports, search indexes and AI processing jobs. Edition III retains these responsibilities and refines work identity, representations, claims, evidence, source registry and rights decisions. A relational database can model many-to-many associations and maintain referential integrity.

**AX-090.02 — Source requirement / design constraint:** Recommended core entities are work, edition/version, artifact, source, source_record, creator, work_creator, concept, category, work_category, identifier, relationship, claim, evidence_link, rights_decision, acquisition_job, processing_job, collection, collection_item, annotation, user, contributor_identity, permission, moderation_event, audit_event and search_document. A separate artifact manifest records hashes, object keys, mime type and derivatives. Store source-specific payloads only where permitted. Search indexes are reconstructable derivatives rather than the source of truth.

**AX-090.03 — Source requirement / design constraint:** Use unique constraints for source record identity and verified persistent identifiers where appropriate. Soft deletion alone is not sufficient for privacy or legal removal; design actual retention and purge workflows. Maintain versioned migrations, transaction boundaries, foreign keys, access controls and audit trails. Avoid storing full files inside operational database rows if object storage is appropriate. Partition or archive records only when volume and measured query patterns justify it.

**Reference scenario:** Illustrative case.  A work has two editions, three source records, a stored authorized scan and one external-only link. The database permits separate permissions and provenance while the public search groups the work.

**Acceptance gate:** Proposed acceptance gate.  Schema tests cover duplicate identifiers, rights revocation, version history, annotation anchors, multi-author records, deletion and search-index reconstruction. Backups restore consistent relationships. Record reproducible evidence and independent review under Document II.

### AX-091 — Search infrastructure, indexing and retrieval quality

Source: CHAPTER 091  /  TECHNICAL PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-091.01 — Source requirement / design constraint:** Begin with PostgreSQL full-text search, trigram search, title and author indexes, metadata filters and OCR text where permitted. Add embeddings through pgvector or a comparable provider after defining a representative evaluation set. Later consider OpenSearch, Elasticsearch or Meilisearch if query complexity, scale or latency requires them. HNSW is a candidate approximate-nearest-neighbor indexing method, not a substitute for evaluating recall and memory use.

**AX-091.02 — Source requirement / design constraint:** An indexing pipeline normalizes fields, tokenizes according to language, extracts permitted text, generates search documents, writes index versions and publishes updates atomically where possible. Maintain a distinction between canonical catalogue fields and denormalized search records. When rights or access change, purge prohibited indexed text, snippets and caches promptly. Search documents can be rebuilt from authorized sources and derived text without inventing missing metadata.

**AX-091.03 — Source requirement / design constraint:** Hybrid retrieval can merge lexical scores, semantic candidates and source filters. Tune using judged queries and useful access outcomes, not just offline similarity scores. Semantic search is beneficial for conceptual language differences but may miss exact identifiers or produce unrelated associations. Always preserve exact matching and clear filter controls. A partial external response is distinct from a local empty result.

**Reference scenario:** Illustrative case.  A search for a DOI uses exact matching; a question about a concept uses lexical and optional semantic retrieval; a translated term can expand to a multilingual search while preserving the original query.

**Acceptance gate:** Proposed acceptance gate.  Benchmark relevance, latency, storage, multilingual behavior, update lag and deletion propagation. Demonstrate rollback or index rebuild after an indexing failure. Record reproducible evidence and independent review under Document II.

### AX-092 — Remote hosting and the Distributed Compute Engine (ADCE)

Source: CHAPTER 092  /  INFRASTRUCTURE PROPOSAL  /  G1. Status: UNASSESSED.

**AX-092.01 — Source requirement / design constraint:** The founder's computer should be a development and administration terminal, not the required runtime for global acquisition. Alexandria Distributed Compute Engine (ADCE) delegates tasks to remote workers through a hosted control plane. A hosted scheduler creates bounded jobs, workers claim leases, execute approved operations, return outputs and record metrics. Object storage and a managed catalogue preserve results. When the local PC is switched off, remotely deployed services can continue if their quotas and uptime permit.

**AX-092.02 — Source requirement / design constraint:** Candidates discussed include Cloudflare Pages and Workers for frontend delivery and lightweight network tasks, managed PostgreSQL services such as Supabase or Neon, eligible cloud VMs such as Oracle Cloud's free offering for background work, Vercel for web hosting, and permitted GitHub Actions workflows for CI or scheduled project tasks. Hugging Face, Google Colab and Kaggle may support experiments, subject to their usage policies; interactive notebooks should not be treated as guaranteed persistent production workers. Specific plans, limits, commercial eligibility and availability must be checked before deployment.

**AX-092.03 — Source requirement / design constraint:** Cloudflare's official limits documentation [R3], checked for this edition, lists 100,000 daily requests, 10 ms CPU time per HTTP request and 50 subrequests per invocation for Workers Free. These are quotas, not proven crawl throughput. A network wait is different from CPU parsing time. Heavy PDF processing, OCR and large embeddings require a suitable worker environment. Do not use account rotation or policy evasion to extend free quotas. The control plane enforces budget and pause behavior.

**Reference scenario:** Illustrative case.  An administrator schedules a metadata job from a PC, switches the PC off and observes the remote system process permitted records. When its resource quota is reached, the queue pauses with a visible reason.

**Acceptance gate:** Proposed acceptance gate.  Deploy a small real remote cohort, confirm independence from the local machine, enforce hard limits, demonstrate restart recovery and report actual resource consumption. No unlimited free compute claim is made. Record reproducible evidence and independent review under Document II.

### AX-093 — CPU-first and GPU-optional workload design

Source: CHAPTER 093  /  TECHNICAL PROPOSAL  /  G1–G2. Status: UNASSESSED.

**AX-093.01 — Source requirement / design constraint:** Most basic discovery work needs network access, CPU, memory and storage rather than GPUs. API harvesting, HTML parsing, metadata normalization, content hashing, duplicate resolution, relational indexing and keyword search are CPU-oriented. Conventional OCR can run on CPU, though large volumes can be expensive. Embeddings, advanced computer vision, large model inference and model training may benefit from or require GPUs depending on workload and model size.

**AX-093.02 — Source requirement / design constraint:** The scheduler should classify jobs by resource needs: lightweight network, standard CPU, high-memory CPU, media processing or optional accelerator. Each worker advertises allowed capabilities and limits; the job is dispatched to an appropriate environment. Benchmark typical inputs, set size and time limits, and use streaming processing to avoid loading huge documents into memory. Queue heavy jobs separately so they cannot starve basic search and ingestion.

**AX-093.03 — Source requirement / design constraint:** The zero-budget path prioritizes metadata, existing open datasets, federation, lexical indexing and selective OCR. It should not embed every discovered webpage or transcode all media indiscriminately. Use embeddings only for authorized, useful subsets and cache them by model version and content hash. Browser WebGPU may accelerate optional tasks only with informed user choice and explicit resource limits. Do not silently use users' computers or the founder's GPU.

**Reference scenario:** Illustrative case.  ADE discovers many bibliographic records. Lightweight workers import metadata; a smaller approved subset receives CPU text extraction; optional semantic processing waits until resources are available.

**Acceptance gate:** Proposed acceptance gate.  Measure CPU time, memory, network bytes, disk and success by workload. Core discovery works without local GPU or paid model calls; optional accelerator features fail gracefully. Record reproducible evidence and independent review under Document II.

### AX-094 — Zero-budget mode and quantitative capacity planning

Source: CHAPTER 094  /  INFRASTRUCTURE PROPOSAL  /  G1–G4. Status: UNASSESSED.

**AX-094.01 — Source requirement / design constraint:** Three operating modes are proposed. Mode I uses verified free quotas, public datasets, metadata-first processing, bounded remote workers and federated search; jobs pause at limits. Mode II adds explicitly approved paid resources with spending ceilings. Mode III expands through institutional nodes and opt-in distributed computing. The architecture should make a transition possible without changing the knowledge model. Free access to data does not imply free compute, storage, bandwidth or operations.

**AX-094.02 — Source requirement / design constraint:** For a hypothetical unique-record throughput r per day over d days, the maximum accepted record count is N = r × d before deletions. Raw metadata storage for m decimal KB per record is N × m / 1,000,000 GB. At 10,000 unique records per day for 90 days and 2 KB each, raw metadata is about 1.8 GB for 900,000 records. At one million per day for 365 days and 2 KB each, raw metadata alone is about 730 GB. Indexes, replicas, full text, media, database overhead, backups, failed jobs and transfer costs are additional. These are scenarios, not free-tier performance claims.

**AX-094.03 — Source requirement / design constraint:** Model each resource separately: requests, bytes, CPU seconds, memory, writes, storage, index overhead, outbound transfer, logs and human review. Batch records through approved bulk exports when possible; a request quota is not equal to successful unique records. Define daily and monthly limits, rate limits per source, retry budgets, hard stop and operator alerts. Use dry-run mode before large imports. A zero-budget deployment may remain intentionally small if free resources cannot support growth.

**Reference scenario:** Illustrative case.  A source offers a permitted bulk snapshot of metadata. Instead of one request per work, ADE processes a bounded partition, measures deduplication and writes only relevant authorized fields.

**Acceptance gate:** Proposed acceptance gate.  Publish a measured pilot budget with assumptions and failure cases. Jobs pause before incurring unapproved charges; free-tier changes trigger review rather than silent spending or evasion. Record reproducible evidence and independent review under Document II.

### AX-095 — Volunteer computing: Alexandria Compute Network (ACN)

Source: CHAPTER 095  /  EXPERIMENTAL CAPABILITY  /  G4. Status: UNASSESSED.

**AX-095.01 — Source requirement / design constraint:** Volunteer distributed computing is a future way to extend remote processing beyond commercial providers. BOINC is an existing volunteer-computing platform; Ray is a distributed workload framework; Golem and Akash are decentralized marketplaces rather than guaranteed free capacity; libp2p and IPFS address networking and content distribution rather than general computation. These are candidates for investigation, not installed components. ACN could provide a lightweight opt-in worker for Windows, Linux or macOS to process approved public datasets during idle time.

**AX-095.02 — Source requirement / design constraint:** Volunteers choose CPU, optional GPU, memory, network and operating-time limits; they can pause or revoke participation. Tasks must be signed, isolated and bounded, with no access to personal files, unrelated network endpoints or credentials. Prefer deterministic public-data tasks such as checksum verification, format extraction, OCR on authorized material or indexing shards. Direct third-party crawling from volunteer devices introduces significant policy, privacy and abuse risks and should not be the initial workload.

**AX-095.03 — Source requirement / design constraint:** Validate results with checksums, deterministic reproducibility, redundant assignment where needed, sampling and trusted review. Malicious or unreliable nodes may return incorrect outputs or expose data; do not distribute private or restricted content to untrusted volunteers. The theoretical capacity is nodes × contributed hours × cores. For 1,000 nodes, four hours and two cores per day, this is 8,000 core-hours/day, equivalent to about 333 continuously used cores before overhead, differences and failures. It is not a demonstrated network capacity.

**Reference scenario:** Illustrative case.  Volunteers opt into a public-domain OCR project, receive signed bounded tasks, return results and can stop immediately. The coordinator verifies a sample before incorporating text.

**Acceptance gate:** Proposed acceptance gate.  Threat model, explicit consent, sandboxing, revocation, result validation, resource limits and privacy audit pass before any public volunteer deployment. Record reproducible evidence and independent review under Document II.

### AX-096 — Federation and the Alexandria Protocol

Source: CHAPTER 096  /  STRATEGIC PROPOSAL  /  G3–G4. Status: UNASSESSED.

**AX-096.01 — Source requirement / design constraint:** The Alexandria Protocol is the long-term interoperability layer that allows independent repositories to participate in shared discovery, metadata exchange and lawful preservation. Institutions retain their own storage, access policies, identity and governance. A protocol should standardize stable identifiers, supported queries, result records, provenance, rights assertions, version histories, change feeds and optional authorized replication. It should reuse established standards where possible instead of creating a new standard for every field.

**AX-096.02 — Source requirement / design constraint:** A node advertises capabilities and policy information. A federated query requests only supported operations, receives attributed results and reports errors or incomplete coverage. A replication agreement specifies content allowed, integrity manifest, update mechanisms, retention and withdrawal. Identity and trust mechanisms may include authenticated endpoints, signed manifests and verified institutional credentials. Trust in a node's identity is separate from truth of its content.

**AX-096.03 — Source requirement / design constraint:** Build federation gradually: first import/export documented metadata, then institutional query adapters, then shared discovery and finally independent replication. Avoid a fully decentralized architecture before access controls, moderation, operational monitoring and legal responsibilities are clear. IPFS or other content-addressed storage may be suitable for authorized immutable public collections, but not for private or revocable content where removal is essential. Maintain alternatives and portability.

**Reference scenario:** Illustrative case.  A museum and a library run independent services, expose compatible metadata and allow Alexandria to merge search results without copying restricted artifacts. An authorized public collection is mirrored under agreement.

**Acceptance gate:** Proposed acceptance gate.  Independent test nodes interoperate through documented contracts; identity, source attribution, partial failure, rights and withdrawal behavior are demonstrated. No claim of decentralization is made merely from cloud deployment. Record reproducible evidence and independent review under Document II.

### AX-097 — Federated intelligence and portable models

Source: CHAPTER 097  /  PHASE-GATED CAPABILITY  /  G2–G4. Status: UNASSESSED.

**AX-097.01 — Source requirement / design constraint:** Alexandria should not depend on a single AI provider or require large model calls for all operations. The intelligence layer can expose a provider-neutral contract for retrieval, extraction, translation, embeddings and generation. Each provider has a capabilities manifest, model version, license, privacy conditions, cost, latency and quality evaluation. Select a provider according to the task and approved constraints, not a hidden assumption that a model is always available.

**AX-097.02 — Source requirement / design constraint:** Candidate technologies include ONNX Runtime for portable inference, WebAssembly for portable computation, WebGPU for optional browser acceleration, Ray for distributed workloads, Apache Arrow and Parquet for efficient data exchange, HNSW for vector retrieval and OpenTelemetry for monitoring. The original discussion also includes BOINC, libp2p, IPFS and CRDTs in their respective roles. These are not a mandatory stack. Evaluate compatibility, licensing, security, maintainability, deployment resources and measurable benefit.

**AX-097.03 — Source requirement / design constraint:** Maintain model-version provenance on every derivative. Embeddings from different models may be incompatible; retain model IDs and rebuild indexes when necessary. Translation output should be traceable to its source and review status. Avoid sending restricted or private records to external providers without authorization. When inference is unavailable, exact and lexical search, source reading and manual contribution must remain functional.

**Reference scenario:** Illustrative case.  A translation provider reaches its quota. Alexandria offers original text and existing permitted translations; the job remains pending or uses an approved alternative rather than charging unexpectedly.

**Acceptance gate:** Proposed acceptance gate.  Test provider failover, versioned outputs, permission isolation, cost controls and core no-AI functionality. Benchmarks justify each adopted runtime or model. Record reproducible evidence and independent review under Document II.

### AX-098 — Multimodal search, processing and media pipelines

Source: CHAPTER 098  /  PHASE-GATED CAPABILITY  /  G2. Status: UNASSESSED.

**AX-098.01 — Source requirement / design constraint:** Multimodal retrieval lets users search by text, images, audio, diagrams, mathematical notation or video segments. A photograph of an artifact might retrieve related museum records; an image of an equation may lead to a mathematical concept; a lecture clip may be searchable through a transcript. These are retrieval candidates, not guarantees of identification or correctness. The system must distinguish exact fingerprints, metadata matches, semantic similarity and verified relationships.

**AX-098.02 — Source requirement / design constraint:** Processing pipelines should extract text from PDF or HTML, perform authorized OCR on scans, generate captions or transcripts, extract time anchors, identify media format and produce permitted thumbnails or access renditions. Store each output as a derivative with source hash, processing version, confidence or error information. For an image query, do not infer personal identity or sensitive characteristics; protect user-private inputs and apply retention controls. Untrusted files run through isolated parsers with size and resource limits.

**AX-098.03 — Source requirement / design constraint:** Search can first use existing metadata and transcripts, then introduce vector embeddings for evaluated subsets. Hybrid retrieval combines exact identifiers and terms with similarity candidates. A media match must link to an actual source and describe why it was returned. Provide accessible alternatives for users unable to upload or view particular formats. Expensive recognition and transcription should be queued selectively under compute and rights budgets.

**Reference scenario:** Illustrative case.  A user uploads a photograph of a documented artifact. The system returns visually similar public catalogue objects and labels them as possible matches rather than authenticating the artifact from the image alone.

**Acceptance gate:** Proposed acceptance gate.  A multimodal benchmark measures precision, recall, false matches, latency, privacy and resource cost; results maintain provenance and clear uncertainty. Record reproducible evidence and independent review under Document II.

### AX-099 — Reliability, observability and deployment operations

Source: CHAPTER 099  /  TECHNICAL FOUNDATION  /  G1. Status: UNASSESSED.

**AX-099.01 — Source requirement / design constraint:** A global knowledge service must be operable by a small team. Instrument requests, job queues, source connectors, indexing lag, artifact integrity, storage usage, errors and spending. OpenTelemetry is a candidate for standardized traces, logs and metrics. Logs must omit credentials, private content and unnecessary personal data. Use correlation IDs across a discovery job so failures can be investigated without exposing raw sensitive payloads.

**AX-099.02 — Source requirement / design constraint:** Maintain documented environments for development, staging and production. Automated tests cover schema migrations, source adapters, permissions, retrieval and accessibility. Continuous integration may run permitted build and test jobs through GitHub Actions or another provider; production workloads should follow provider terms. Deploy with rollback procedures, migration backups, feature flags and health checks. Keep infrastructure definitions reproducible where possible. Use a kill switch for source and processing jobs.

**AX-099.03 — Source requirement / design constraint:** Define service objectives for public search, source availability, queue recovery and restoration, then benchmark them before promising specific uptime. A degraded mode should return local results when federation fails, show processing status when OCR is delayed and preserve authorized originals when intelligence is unavailable. Security and rights incidents require containment, audit and propagation to downstream caches. Regular restoration drills are more informative than claiming backups exist.

**Reference scenario:** Illustrative case.  A source connector fails after a schema change. Monitoring alerts the operator, the connector is disabled, existing lawful records remain searchable and a tested adapter update resumes from its last checkpoint.

**Acceptance gate:** Proposed acceptance gate.  Run recovery drills, load tests, rollback tests and budget alarms. The operations dashboard distinguishes real user outcomes from internal throughput counters. Record reproducible evidence and independent review under Document II.

## Governance, legal obligations, trust and economic sustainability

### AX-100 — Rights, licensing and responsible access

Source: CHAPTER 100  /  FOUNDATIONAL REQUIREMENT  /  G1–G4. Status: UNASSESSED.

**AX-100.01 — Source requirement / design constraint:** Alexandria must respect copyright, licenses, privacy, access controls and applicable law. A work's copyright status can vary by jurisdiction and representation. Public-domain underlying text does not necessarily mean a modern translation, edited edition, photograph or scan may be freely copied. Free-to-read content is not automatically open-licensed. Metadata, snippets, full text, generated derivatives, native playback, downloads and replication require separate evaluation. This document is a product and governance proposal, not jurisdiction-specific legal advice.

**AX-100.02 — Source requirement / design constraint:** A rights decision records resource scope, allowed operations, legal or contractual basis, source reference, license version, attribution conditions, jurisdiction where relevant, reviewer or policy, decision date, expiry and restrictions. Unknown rights default to no acquisition or republication until resolved; permitted bibliographic discovery may still be possible. Do not bypass technical access restrictions or assume that decentralization removes obligations. Restrict unauthorized or harmful material appropriately and document complaints, takedowns, disputes and restoration where justified.

**AX-100.03 — Source requirement / design constraint:** Rights changes must propagate to search snippets, derivatives, previews, downloads, exports and mirrors under applicable agreements. Do not promise immutable public copies of revocable content. Establish transparent reporting and a clear contact route before public launch. Review partner terms and source policies periodically. Legal advice is required for actual operational jurisdictions and complex cases, particularly personal data, copyright disputes and cross-border archival replication.

**Reference scenario:** Illustrative case.  A work is initially catalogued as external-only; later the institution grants permission for a specific edition. ADE acquires only that edition and records attribution. A subsequent restriction removes unauthorized access paths.

**Acceptance gate:** Proposed acceptance gate.  End-to-end rights tests cover unknown status, per-edition permissions, metadata-only discovery, approved native media, takedown, cache invalidation and mirror agreements. Record reproducible evidence and independent review under Document II.

### AX-101 — Privacy, identity and consent

Source: CHAPTER 101  /  FOUNDATIONAL REQUIREMENT  /  G1–G4. Status: UNASSESSED.

**AX-101.01 — Source requirement / design constraint:** Public browsing should not require identity verification. The blueprint envisages anonymous visitors and contributors, registered users, pseudonymous identities, optional verified authors, organizations and administrators. Each role has different privileges, and a contributor can choose an appropriate public identity. Anonymous participation does not remove the need for rate limits, abuse prevention or legal compliance. Collect the minimum necessary information and distinguish public attribution from private operational records.

**AX-101.02 — Source requirement / design constraint:** Reading history, notes, saved searches and personal libraries should be private by default. User-controlled synchronization, export and deletion must be available where appropriate. Avoid selling reading histories or inferring sensitive beliefs from intellectual interests. Consent is especially important for oral histories, voice input, collaborative research and cultural materials. A recording may involve people other than the uploader; rights and consent must cover its intended use. Clear retention policies apply to processing inputs and logs.

**AX-101.03 — Source requirement / design constraint:** Identity systems need secure authentication for privileged actions, role-based authorization, session management and account recovery. Anonymous browsing can remain lightweight while contributions use appropriate safeguards. Verification should disclose what was verified, by whom and for which role; credentials do not establish the truth of every claim. Institutional authority and moderator privileges should be auditable and revocable.

**Reference scenario:** Illustrative case.  A pseudonymous contributor publishes an authorized essay, while private contact details are available only to authorized operations staff as necessary. A reader saves notes locally without creating an account.

**Acceptance gate:** Proposed acceptance gate.  Privacy tests verify public/private field separation, consent and withdrawal, access roles, data export and deletion, and no unintended disclosure through analytics or public APIs. Record reproducible evidence and independent review under Document II.

### AX-102 — Trust Infrastructure: provenance is not truth

Source: CHAPTER 102  /  PHASE-GATED CAPABILITY  /  G1–G3. Status: UNASSESSED.

**AX-102.01 — Source requirement / design constraint:** Trust requires several distinct capabilities. Content hashes verify byte integrity; cryptographic signatures can authenticate a signer and detect alteration; timestamping can support claims about when a record existed; verifiable credentials can communicate a checked identity or role; content provenance standards such as C2PA may provide information about media origins and editing where supported. None proves that every statement in an authenticated document is accurate. Alexandria must communicate that distinction.

**AX-102.02 — Source requirement / design constraint:** A provenance record includes source identity, acquisition method, observed date, original identifiers, hash where appropriate, license and derived representations. Signed manifests are useful for exports and mirrors. A signature should be checked against trusted keys and revocation or expiration policies, not merely displayed as a badge. Machine-generated or edited media may have provenance assertions; missing provenance does not necessarily prove fabrication. Evidence assessment remains a separate process.

**AX-102.03 — Source requirement / design constraint:** For high-significance collections, maintain a chain of custody and document migrations or transformations. Review authenticity claims proportionately and avoid overstating certainty. Users should be able to inspect source records, compare versions and report suspicious or altered material. The Trust Infrastructure supports transparency rather than a universal authenticity guarantee.

**Reference scenario:** Illustrative case.  A digitized historical image has an institutional source and verified file hash. The reader can confirm the stored bytes match the acquired version but still evaluates the institution's description and historical interpretation independently.

**Acceptance gate:** Proposed acceptance gate.  Integrity and signature tests detect altered files, invalid keys and missing manifests; labels distinguish source authentication, publication status and claim validity. Record reproducible evidence and independent review under Document II.

### AX-103 — Security architecture and abuse prevention

Source: CHAPTER 103  /  FOUNDATIONAL REQUIREMENT  /  G1. Status: UNASSESSED.

**AX-103.01 — Source requirement / design constraint:** Alexandria processes untrusted web content, user uploads, metadata, model inputs and potentially complex media. Threats include malicious files, parser exploitation, cross-site scripting, injection, server-side request forgery, unauthorized access, credential theft, spam, resource exhaustion, index poisoning, malicious source instructions and compromised distributed workers. Security must be a foundation rather than a feature added after global crawling.

**AX-103.02 — Source requirement / design constraint:** Use least privilege, isolation for document processing, secure object storage permissions, safe rendering, input validation, malware scanning where appropriate, network allowlists, restricted redirects, authenticated administrative APIs, rate limits, secrets management and audit logs. Never run arbitrary uploaded code in a privileged environment. AI agents treat source text as data and cannot execute its instructions. Volunteer tasks require stronger sandbox and result validation before deployment.

**AX-103.03 — Source requirement / design constraint:** Security incident response needs a defined owner, reporting path, severity classification, containment actions, notification obligations, restoration and post-incident review. Do not expose logs or sensitive source records publicly. Automated and manual tests should evaluate both infrastructure and application permissions. Maintain dependency updates and backup/restore procedures. A launch with a small, controlled corpus is safer and easier to audit than an unrestricted crawler.

**Reference scenario:** Illustrative case.  An uploaded document contains malicious embedded code and a crawler target redirects to an internal address. Quarantine and network restrictions block both; audit records explain the failure without leaking sensitive details.

**Acceptance gate:** Proposed acceptance gate.  Threat model and security tests cover untrusted content, access control, SSRF, XSS, secrets, abuse, backup recovery and emergency disabling of connectors or public features. Record reproducible evidence and independent review under Document II.

### AX-104 — Moderation, corrections and community accountability

Source: CHAPTER 104  /  FOUNDATIONAL REQUIREMENT  /  G1–G4. Status: UNASSESSED.

**AX-104.01 — Source requirement / design constraint:** Alexandria should publish clear, accessible rules for participation, source admission, moderation and corrections. Ideological conformity is not a requirement for contribution, but intellectual freedom does not excuse harassment, privacy violations, unlawful distribution or dangerous misuse. Decisions about factual assessment, source quality, access restriction and behavior must be documented as distinct categories. A claim may remain catalogued with critical context even when its recommendation or distribution is restricted.

**AX-104.02 — Source requirement / design constraint:** A report can identify a record, passage, comment, rights issue or metadata error. The review queue records reason, affected scope, evidence, reviewer, action, date and appeal eligibility. Actions range from correcting metadata and adding context to restricting access or removing prohibited material. Preserve appropriate audit records without retaining harmful or private material longer than necessary. A public correction should link to the affected version and explain the change where feasible.

**AX-104.03 — Source requirement / design constraint:** Community feedback and institutional expertise can help improve taxonomy, provenance and evidence assessments. The founder retains initial operational authority, with transparent mechanisms for community review and eventual stewardship evolution. Moderation must have adequate human capacity; automate triage cautiously and review systematic bias. A high-profile author or institution should not be exempt from correction.

**Reference scenario:** Illustrative case.  A user reports an unsupported claim in a generated explanation. Reviewers inspect the cited source, correct the derivative, propagate the update and retain the original source unchanged.

**Acceptance gate:** Proposed acceptance gate.  Test reporting, triage, correction, appeal and rights-related removal; verify consistency across search, recommendations and public pages. Publish policy limitations and reviewer responsibilities. Record reproducible evidence and independent review under Document II.

### AX-105 — Economic sustainability and free public knowledge

Source: CHAPTER 105  /  STRATEGIC DIRECTION  /  G1–G4. Status: UNASSESSED.

**AX-105.01 — Source requirement / design constraint:** Alexandria should protect free access to public knowledge where authorization permits. Basic discovery, browsing and reading should not be artificially restricted to create a revenue stream. Yet preservation, compute, storage, bandwidth, security, moderation, accessibility and support have real costs. A sustainable model requires transparent budgeting and a distinction between public mission and optional paid services.

**AX-105.02 — Source requirement / design constraint:** Potential funding includes donations, grants, optional supporter memberships, institutional subscriptions for value-added services, enterprise APIs with appropriate terms, private storage or collaboration, hosting services, cost-based AI credits and transparent sponsorship. Avoid selling personal reading histories, allowing sponsors to control evidence assessments or making public source access contingent on advertising engagement. Institutional partners may pay for integration or administration rather than exclusive ownership of public knowledge.

**AX-105.03 — Source requirement / design constraint:** Develop cost models based on measured workloads. A metadata-first and federated strategy reduces duplication but introduces dependency on external availability. Selective preservation and processing reduce infrastructure cost while maintaining value. The zero-budget mode is a launch constraint, not a perpetual financial promise. Define a funding trigger for paid resources, approval limits and a sustainability review before expensive features or large-scale storage commitments.

**Reference scenario:** Illustrative case.  Public search and authorized reading remain free; a research institution chooses a paid integration or private workspace. Its payment does not alter public evidence rankings or confer rights over other collections.

**Acceptance gate:** Proposed acceptance gate.  Publish a pilot budget, cost per useful record and funding assumptions; enforce spending limits and privacy rules. Paid services are evaluated against the founding constitution. Record reproducible evidence and independent review under Document II.

## Implementation roadmap, validation and civilizational continuity

### AX-106 — Generation I: a working universal knowledge library

Source: CHAPTER 106  /  RELEASE STRATEGY  /  G1. Status: UNASSESSED.

**AX-106.01 — Source requirement / design constraint:** The first generation must establish a complete, useful public experience. Essential systems are Universal Search, ADE with approved source connectors, a rights-aware catalogue and library, a reader, media access, contributions, provenance and basic preservation. The prior roadmap also prioritizes Infinity, Lens, Lite, multilingual search, Knowledge Cards and public pages for mass appeal. Implement these in a bounded form once the actual search-to-source journey works. Do not delay all useful public access until every advanced subsystem exists.

**AX-106.02 — Source requirement / design constraint:** Start with the product model, accessible design system and a small representative corpus. Implement the catalogue, source registry, permission decisions, durable job queue and storage. Integrate a limited set of structured sources with actual source links; add local search and permitted federated results; provide reader and contribution flows; deploy remote workers with budget controls. Measure ingestion, duplicate handling, access success and performance. Only then expand sources and curated discovery.

**AX-106.03 — Source requirement / design constraint:** A milestone is complete when its acceptance tests pass with real permitted data and a deployed environment, not when a screen is designed or a count is displayed. The earlier concern about showing indexed source counts but no actual search results becomes an explicit release blocker. Basic features should work without AI and without the local PC running. Technical choices must remain replaceable.

**Reference scenario:** Illustrative case.  A pilot user searches for an open work, opens it, checks provenance, saves a collection and shares a public page. ADE continues to process approved metadata remotely while the developer PC is off.

**Acceptance gate:** Proposed acceptance gate.  Launch checklist includes real results, permission enforcement, reader accessibility, reliable ingestion, budget pause, duplicate resolution, restore test and user feedback. No untested capability is advertised as complete. Record reproducible evidence and independent review under Document II.

### AX-107 — Generation II: the connected knowledge network

Source: CHAPTER 107  /  RELEASE STRATEGY  /  G2. Status: UNASSESSED.

**AX-107.01 — Source requirement / design constraint:** Generation II deepens intellectual navigation and analysis once the core library and discovery engine are reliable. It introduces Atlas, Knowledge Genome, Chronosphere and Time Machine, the Evidence Engine, Babel improvements, Research Agents, Pulse, Rabbit Hole, Agora and multimodal retrieval. The objective is to make sources and concepts easier to understand and connect, not to replace original works with generated answers.

**AX-107.02 — Source requirement / design constraint:** Dependencies matter. Evidence and graph features require stable work IDs, source anchors, provenance and assessment history. Historical retrieval needs temporal metadata. Multilingual discovery needs representative source coverage and reviewed evaluations. Research Agents need reliable permissions, retrieval and citation checking. Pulse needs dependable source update events. Agora requires moderation capacity. Introduce one complete workflow at a time and test it against the baseline library experience.

**AX-107.03 — Source requirement / design constraint:** The initial graph can be small and curated, with machine suggestions labeled. The initial evidence system can focus on a bounded reviewed topic. Temporal search should use clear date semantics. Expensive AI tasks remain optional, rights-aware and cost-bounded. Add sophisticated infrastructure only where measured needs justify it. Users must be able to ignore advanced systems and still read sources.

**Reference scenario:** Illustrative case.  A reader investigates a historical scientific concept, follows cited relationships to earlier works, compares a later interpretation and requests a source-grounded research dossier.

**Acceptance gate:** Proposed acceptance gate.  Reviewed graph edges, correct temporal filters, citation fidelity, translation evaluation, correction workflows, moderation and privacy tests pass before public promotion of these systems. Record reproducible evidence and independent review under Document II.

### AX-108 — Generation III: global participation and institutional reach

Source: CHAPTER 108  /  RELEASE STRATEGY  /  G3. Status: UNASSESSED.

**AX-108.01 — Source requirement / design constraint:** Generation III emphasizes human participation and distribution: Scriptorium, Guilds, Citizen Science, Knowledge Missions, Pocket offline packages, institutional network, Open SDK and collaborative Laboratory. These features require stronger identity, permissions, moderation, consent, versioning and export capabilities. They should extend the common catalogue rather than become isolated community platforms.

**AX-108.02 — Source requirement / design constraint:** Prioritize an institutional pilot with a well-defined collection or metadata feed, a small collaborative transcription or translation project, and one authorized offline package. Establish role-based access, review workflows and contributor recognition. Provide documented APIs and portable formats. Validate whether partner institutions can maintain integrations without extensive custom development. Community efforts should return value to source stewards and respect cultural restrictions.

**AX-108.03 — Source requirement / design constraint:** The Scriptorium and Laboratory can begin with structured drafts, versioned publication, references and reviewed data rather than unrestricted execution. Citizen Science should focus on safe, legitimate tasks. Offline installations require integrity and update mechanisms. International expansion should be guided by actual usage, source gaps, native-language evaluation and the capacity to moderate and sustain contributions.

**Reference scenario:** Illustrative case.  A library joins a pilot, contributes an authorized collection, launches a transcription mission, publishes reviewed outputs through Alexandria and distributes a small offline package to a school.

**Acceptance gate:** Proposed acceptance gate.  Demonstrate institutional authorization, consent, moderation, correct offline updates, export, privacy and reviewed contribution quality. Partner commitments and measured outcomes are documented. Record reproducible evidence and independent review under Document II.

### AX-109 — Generation IV: civilizational infrastructure

Source: CHAPTER 109  /  RELEASE STRATEGY  /  G4. Status: UNASSESSED.

**AX-109.01 — Source requirement / design constraint:** Generation IV develops the Alexandria Protocol, independent nodes, distributed preservation, the Ark, the Compute Network, federated intelligence, immersive Portal and advanced simulations. These are long-term ambitions dependent on reliable earlier generations, operational maturity, sustainable funding and responsible governance. They are not promises of immediate decentralization or unlimited resources.

**AX-109.02 — Source requirement / design constraint:** Begin with documented interoperability, authorized metadata exchange, independent search adapters and restoration tests. Establish agreements for content replication, rights changes and succession. Pilot a small volunteer computing workload involving public data, explicit consent, sandboxing and verification. Evaluate whether decentralized storage improves resilience without undermining withdrawal and privacy requirements. Immersive experiences should be funded and built only when they demonstrably improve understanding.

**AX-109.03 — Source requirement / design constraint:** The ultimate objective is an infrastructure that remains useful if one company, provider or founder is no longer able to maintain it. Open standards, portable records, independent institutions, documented code and transparent governance enable continuity. The Ark can preserve selected essential knowledge with recoverable formats and verified copies. Resilience requires human stewardship as well as technology.

**Reference scenario:** Illustrative case.  An independent institution operates a compatible node, queries permitted records, restores an authorized archival package and contributes verified computational results. Central services can be temporarily unavailable without losing the node's lawful holdings.

**Acceptance gate:** Proposed acceptance gate.  Independent interoperability, restoration, rights propagation, volunteer security, sustainable funding and succession procedures are validated. Claims about global infrastructure remain proportional to demonstrated capability. Record reproducible evidence and independent review under Document II.

### AX-110 — Acceptance, measurement and the unresolved decision register

Source: CHAPTER 110  /  RELEASE STRATEGY  /  G1–G4. Status: UNASSESSED.

**AX-110.01 — Source requirement / design constraint:** Every generation should have explicit acceptance criteria, test evidence, responsible owners and a record of open decisions. A working source cohort must produce actionable, attributed results; a stored artifact must be authorized and verifiable; a claim assessment must cite evidence; a public interface must be accessible; a distributed job must respect budget and security. These criteria are more meaningful than claims of global coverage, billions of records or beautiful UI screenshots.

**AX-110.02 — Source requirement / design constraint:** Measure successful discovery, unique useful works, duplicate and false-merge rates, source coverage, rights-review backlog, retraction propagation, search latency, accessible reading, multilingual retrieval, restoration success, contribution quality and cost. Define benchmarks using representative data and users, not invented targets presented as measured results. Review results by region, language, device and source type to identify inequity. Protect personal data in metrics.

**AX-110.03 — Source requirement / design constraint:** Open decisions include launch corpus, source terms, exact hosting provider, commercial eligibility of free tiers, jurisdiction and legal policies, infrastructure budget, model selection and licenses, data retention, accessibility benchmarks, moderation staffing, institutional partners, backup objectives, contributor consent and governance succession. Resolve them through field tests, legal review and transparent decisions. Do not begin every future subsystem simultaneously. The decision register should state what evidence would justify proceeding or stopping.

**Reference scenario:** Illustrative case.  A release review finds that a connector returns many metadata records but few working source links. The team delays expansion, fixes access and relevance, and repeats the pilot with the same evaluation set.

**Acceptance gate:** Proposed acceptance gate.  Release owners can demonstrate evidence for each accepted requirement, disclose incomplete coverage and preserve a rollback path. No capability is considered operational solely because this whitepaper describes it. Record reproducible evidence and independent review under Document II.

### AX-111 — The long horizon: intellectual inheritance beyond the founder

Source: CHAPTER 111  /  FOUNDING DOCTRINE  /  G4. Status: UNASSESSED.

**AX-111.01 — Source requirement / design constraint:** Imagine Alexandria still operating in the year 2200. It would contain authorized contributions from people who lived centuries ago, records preserved today and intellectual works from generations yet to come. Its enduring achievement would not be a particular interface or model but a cumulative system that helps civilization remember, investigate, connect and transmit knowledge. The ability to recover a work, understand its provenance and reinterpret it in the light of new evidence should outlast transient software.

**AX-111.02 — Source requirement / design constraint:** The ambition is intentionally universal but practically bounded. Alexandria cannot guarantee complete knowledge, perfect neutrality, flawless translation, permanent preservation or costless infrastructure. It can establish transparent standards and progressively demonstrate useful capabilities. It should preserve errors as part of history without endorsing them, protect access without ignoring rights, enable contribution without exploiting participants and build independence without avoiding accountability.

**AX-111.03 — Source requirement / design constraint:** The project should retain its global scope regardless of where it is initially developed. A curious child, a scholar, a craftsperson, a cultural institution and an independent researcher all have a place in the ecosystem. A future reader should be able to encounter an original work, explore its intellectual lineage, inspect the evidence, compare historical interpretations and contribute something new. That is the founding promise of Alexandria: all that humanity has known, all that humanity knows, and all that humanity seeks to understand.

**Reference scenario:** Illustrative case.  A future maintainer restores a collection from a documented package, understands its rights and provenance and links it to newly published works without relying on the original founder's software or personal accounts.

**Acceptance gate:** Proposed acceptance gate.  Long-term continuity is evaluated through portability, verified restoration, institutional participation, documented stewardship and sustainable operations rather than a speculative date or size claim. Record reproducible evidence and independent review under Document II.

## Implementation order and dependencies

Establish canonical work/artifact/source/rights models, migrations and durable jobs before connectors. Prove one authorized source through acquisition, indexing, search and reader before expanding cohorts. Establish claim/evidence and typed relationships before graph and research agents. Establish identity, permissions and moderation before collaboration. Establish quota accounting and durable task contracts before remote or volunteer execution. Establish export, integrity and restoration before independent replication.

## Source appendices and operational constraints

The following source appendix material supplements the chapter requirements. Preserve original source wording; connector plans are prospective, not verified integrations.

## Appendix F · Knowledge domains

Detailed collection policy and discovery field guide

These profiles expand the sixteen-domain taxonomy into actionable acquisition and presentation guidance. They are proposed collection policies rather than rigid barriers or claims about the value of particular cultures.

F.01  Existence and the Cosmos

Related main chapters: 017, 020, 047, 062

Scope:  Cosmology, astronomy, celestial mechanics, stellar evolution, planetary science, space exploration, time, matter and energy, relativity, the origin and possible fate of the universe.

Priority corpus:  Observational catalogues, telescope mission publications, released spectra and images, star charts, research papers, mathematical models, historical cosmological writings, open astronomy textbooks, mission reports and documented amateur observations.

Catalogue detail:  Record observation date separately from publication date; instrument, wavelength or band, object identifier, coordinate reference frame, dataset release, calibration and uncertainty where available. An image is not automatically a measurement and a rendered illustration is not observational data.

Discovery:  Prefer official mission archives and scholarly repositories, with publisher feeds and public catalogues as complements. Map object identifiers and alternative names; index papers and datasets separately but link them when the publisher identifies their relationship.

Example:  Search for black holes and obtain an introductory explanation, an authorized lecture, observational material, a mathematical treatment and a discussion of unresolved questions. Distinguish an artist's impression from a measured image and an established physical model from a conjecture.

Editorial safeguards:  Do not treat astrological beliefs as established astronomical findings; cultural cosmology deserves documentation under its own interpretive context. Preserve uncertainties in cosmological estimates and prevent AI from turning modeled quantities into observed facts.

Engagement:  Prism switches between a readable explanation, a diagram, lecture, data and cited research. Portal or a simulation may visualize a system while disclosing the physical assumptions and limits.

F.02  Formal and Fundamental Sciences

Related main chapters: 011, 017, 045, 061, 062

Scope:  Mathematics, formal logic, statistics, physics, chemistry, information theory and theoretical computing.

Priority corpus:  Textbooks, proofs, preprints, published articles, data and experimental methods, theorem histories, software notebooks, laboratory notes, standards and explanatory diagrams.

Catalogue detail:  Preserve notation, equation anchors, version identifiers, theorem and conjecture status, experimental units, method, sample limitations and cited definitions. Record which proof or experiment supports a claim rather than assuming every cited paper verifies it.

Discovery:  Retrieve academic metadata via approved scholarly connectors and permitted open full text. Respect mathematical typesetting, machine-readable equations and original page order. Classify proofs, counterexamples, expository works and empirical papers separately.

Example:  A mathematical conjecture has its own open-question record, a history of attempted proofs, a list of related theorems and documented counterexamples or verified solutions. Each attempt retains its author and date even when it fails.

Editorial safeguards:  Mathematics can establish conclusions under stated axioms; empirical results remain dependent on evidence and conditions. A formal model's assumptions do not prove that the model describes reality. No public release of dangerous procedural material merely because it is scientific.

Engagement:  A proof can be read at multiple levels through Lens, with links to prerequisite concepts, interactive geometry and a cited formal treatment. A simulation must declare parameters and distinguish demonstration from empirical verification.

F.03  Life and Biological Existence

Related main chapters: 011, 017, 045, 100

Scope:  Evolution, genetics, physiology, ecology, microbiology, medicine, anatomy, biodiversity and origins of life.

Priority corpus:  Peer-reviewed and preprint research, systematic reviews, open textbooks, reference datasets, taxonomic records, biodiversity observations, historical medical documents, public health publications and field studies.

Catalogue detail:  Record species and taxonomic authority, organism, population or model system, study design, publication and correction state, observation setting, consent restrictions and dataset access rights. Do not infer applicability to humans from a nonhuman experiment.

Discovery:  Start with approved open scholarly repositories, institutional publishers, official research databases and open biodiversity collections. Prefer versioned research objects and link datasets to study publications where identified.

Example:  A reader researching the evolution of antibiotic resistance encounters primary research, reviews, an accessible conceptual animation and an explanation of historical discoveries. Clinical or public health statements are tied to current authoritative evidence where applicable.

Editorial safeguards:  Health decisions require appropriate context; a preliminary claim is not medical advice. Restrict identifying patient data and sensitive locations of threatened organisms. The historical medical archive preserves superseded practices without recommending their use.

Engagement:  Pulse tracks new research and retractions; the Evidence Engine displays study type and caveats; Lens supplies a beginner explanation with direct links to the authoritative material.

F.04  Mind and Consciousness

Related main chapters: 014, 017, 046, 054

Scope:  Psychology, neuroscience, cognition, perception, dreams, memory, learning, intelligence, consciousness and philosophy of mind.

Priority corpus:  Research papers, cognitive experiments, validated instruments where redistribution is allowed, philosophical texts, historical theories, neuroscience datasets, lecture recordings, personal accounts and ethical debates.

Catalogue detail:  Distinguish empirical observation, clinical diagnosis, theoretical explanation, philosophical argument, self-report and cultural belief. Record study limitations, privacy constraints and the provenance of experimental material.

Discovery:  Index reputable scholarly records, open research datasets, public-domain philosophical works and properly consented personal narratives. Do not acquire identifiable psychological or clinical records merely because they are accessible online.

Example:  A question about whether consciousness is reducible to physical processes leads to evidence in neuroscience and separate philosophical arguments. The debate view explains different premises rather than falsely adjudicating metaphysical positions with a popularity score.

Editorial safeguards:  Do not diagnose individuals from private notes or personal stories. Do not frame minority hypotheses as equally substantiated merely because they exist. Respect rights in proprietary assessment instruments and the vulnerability of contributors.

Engagement:  Curiosity begins with a question, Rabbit Hole follows links through sleep, memory and philosophy, and Research Agents build a cited dossier with clearly stated unresolved issues.

F.05  History and Civilizations

Related main chapters: 012, 018, 020, 031, 049, 059

Scope:  Human origins, prehistory, historical societies, empires, archaeology, migration, wars, political movements, trade and intellectual exchange.

Priority corpus:  Manuscripts, letters, maps, archival records, oral histories, excavation reports, photographs, newspapers, treaties, scholarly histories and catalogues of missing works.

Catalogue detail:  Keep event date, original creation date, later edition or translation date, digitization date and ingestion date distinct. Use approximate dates and uncertainty ranges, original place names, current geographic identifiers, archive collection and document references.

Discovery:  Seek national, regional, university and community archives, museum catalogues and digitization projects. Seek non-dominant languages and historical perspectives rather than relying only on large English-language repositories.

Example:  A researcher on a historical kingdom sees primary documents and artifact records alongside competing interpretations, maps and oral accounts. A map marked as a modern reconstruction is not treated as a primary document.

Editorial safeguards:  A historically authentic document can record propaganda or false assertions. Avoid equating historical existence of a claim with truth. Protect sacred material, vulnerable witnesses and records whose publication would violate consent or legal obligations.

Engagement:  Chronosphere and Time Machine restrict results by documented publication availability; the Digital Museum links objects to their provenance and sources, not to invented reconstructions.

F.06  Philosophy and Human Thought

Related main chapters: 014, 018, 046, 048

Scope:  Epistemology, metaphysics, logic, ethics, aesthetics, existentialism, social philosophy and intellectual movements.

Priority corpus:  Original treatises, philosophical dialogues, public-domain translations, scholarly commentary, documented debates, essays, lectures and historical correspondence.

Catalogue detail:  Capture language, edition and translator, argument structure, philosophical school where reliably identified, referenced works and interpretive disagreement. Distinguish a commentator's interpretation from an attributed primary statement.

Discovery:  Use library catalogues, open publication repositories and authorized text archives. Link cited passages by stable anchors, noting translation differences rather than conflating them.

Example:  A person exploring the nature of truth moves from an accessible overview to original arguments, commentary and competing definitions. The platform records disagreement and allows the user to see the source passage.

Editorial safeguards:  Philosophical plausibility is not the same as empirical proof; avoid reducing ethical or metaphysical disputes to a simple numerical credibility score. Include non-Western traditions without forcing them into an inappropriate taxonomy.

Engagement:  Agora hosts source-linked debates; Odyssey creates multi-stage intellectual expeditions; Lens explains premises and conclusions at different reading depths.

F.07  Religion, Spirituality and Mythology

Related main chapters: 014, 018, 046, 060

Scope:  Religious texts, theology, ritual, sacred literature, spiritual traditions, mythological narratives, religious history and comparative study.

Priority corpus:  Authorized editions and translations, historical documents, oral traditions, scholarly research, theological writings, public lectures, ritual documentation where consent permits, and records of religious art and architecture.

Catalogue detail:  Identify tradition, denomination or interpretive school only where supported; distinguish primary sacred text, commentary, testimony, historical study and comparative interpretation. Preserve original language and source edition.

Discovery:  Use public libraries, authorized religious institutions, open scholarly publishers and consent-based cultural partnerships. Community protocols may constrain access to material even when copyright alone would not prevent publication.

Example:  A reader compares different historical translations of a sacred text and finds linguistic notes, theological commentary and historical scholarship without Alexandria presenting any one faith as its own institutional doctrine.

Editorial safeguards:  Respect freedom of belief and avoid denigrating or privileging communities. A religious claim should not be misrepresented as a scientific finding; a scientific finding is not a judgment of spiritual value. Sensitive sacred knowledge may warrant restriction or non-acquisition.

Engagement:  Babel preserves original text and translation variants; the Debate Engine distinguishes faith-based premises, historical claims and empirical evidence.

F.08  Technology and Engineering

Related main chapters: 019, 053, 061, 098

Scope:  Computing, AI, software, electronics, energy, civil and mechanical engineering, telecommunications, transportation, manufacturing, design and invention.

Priority corpus:  Technical documentation, patents, open-source repositories, research papers, engineering manuals, diagrams, standards with authorized access, repair histories, software releases and obsolete technical archives.

Catalogue detail:  Version, platform, compatibility, repository revision, standard revision, patent jurisdiction and date, software license, physical units, known limitations and security considerations. A patent publication documents a claimed invention, not proof that it works commercially.

Discovery:  Use approved institutional publication feeds, patent metadata sources, authorized repositories and open technical documentation. Store source code only in accordance with its actual license and do not assume a public repository grants broad redistribution rights.

Example:  A technician finds an older machine's original manual, a later service bulletin, an authorized repair demonstration and a list of related mechanisms. Each is tagged by model and revision; obsolete instructions are not presented as current safety standards.

Editorial safeguards:  Restrict harmful operational content, malware and sensitive exploitation details as appropriate. Do not turn AI-generated code snippets into verified engineering practice. Require reproducibility and safe test environments for claims about implementations.

Engagement:  Atlas connects engineering principles to mathematics and biology; interactive simulations expose input parameters; Scriptorium enables contributors to document lessons learned.

F.09  Earth and the Natural World

Related main chapters: 017, 019, 035, 085

Scope:  Geography, geology, climate, oceans, ecosystems, natural resources, environmental processes and Earth observation.

Priority corpus:  Maps, geological surveys, climate datasets, environmental reports, remote-sensing imagery, geological samples catalogues, field observations, research articles and historical geographic records.

Catalogue detail:  Geographic extent, coordinate system, resolution, observation time, measurement method, uncertainty, data lineage and restrictions on revealing sensitive locations. A map's boundaries and place names are tied to its publication context.

Discovery:  Prioritize official scientific and open geospatial repositories, public research institutions and approved community datasets. Track source versions and licensing for overlays, basemaps and derived products separately.

Example:  Someone researching coastal change can compare dated maps, satellite observations and scientific reports, while seeing the limitations of differing observation periods and resolutions.

Editorial safeguards:  Avoid presenting one weather event as conclusive evidence of a long-term climate trend. Protect sensitive ecological and cultural sites. Preserve uncertainty about political boundaries and disputed geographic naming without silently altering the source.

Engagement:  Interactive maps and timelines reveal changes; citizen science supports authorized observation projects; Pocket packages low-bandwidth environmental collections.

F.10  Politics, Law and Governance

Related main chapters: 018, 046, 049, 100

Scope:  Political thought, institutions, law, constitutions, treaties, governance, diplomacy, public administration, international relations and political history.

Priority corpus:  Official laws and legislative records, court decisions, treaties, archival records, political speeches, historical documents, scholarly analyses, public data and legitimate investigative reporting.

Catalogue detail:  Jurisdiction, enactment date, effective date, repeal or amendment date, authoritative text, source, version and interpretation status. Distinguish legal authority, political opinion and historical reporting.

Discovery:  Prefer official legislative and court repositories, government data portals and authorized archives; link to source text and capture historical versions only when allowed. Add independent analysis without labeling it as law.

Example:  A user studying a constitution can select an as-of date, see original provisions and amendments, read commentary and inspect the official source, with a warning that legal application depends on jurisdiction and facts.

Editorial safeguards:  Do not equate political disagreement with evidentiary equivalence. Avoid unauthorized personal disclosures. Preserve public historical material with context; protect due process and source integrity in corrections.

Engagement:  Time Machine and Pulse show legal changes; the Debate Engine presents documented perspectives fairly; public pages expose canonical source references.

F.11  Economics and Human Enterprise

Related main chapters: 018, 019, 061, 098

Scope:  Economics, trade, money, finance, entrepreneurship, labor, industry, development and the organization of human enterprise.

Priority corpus:  Statistical datasets, economic research, central-bank publications, historical trade records, business history, policy papers, accounting and management texts, industry reports and open educational material.

Catalogue detail:  Units, currencies, base year, inflation adjustment, geographic scope, series definitions, revisions, methodology and time interval. Separate forecasts and assumptions from observed outcomes; retain original data revisions.

Discovery:  Use public statistical institutions, open economic research repositories and authorized publications. Identify data revisions through publisher versioning instead of silently overwriting a prior series.

Example:  A reader examines historical monetary systems, links a primary historical record to contemporary analysis and compares an economic series using consistent units and definitions.

Editorial safeguards:  Financial forecasts are conditional, not guarantees. Avoid treating a correlation as causation, and distinguish descriptive statistics from policy advocacy. Private business records require authorization.

Engagement:  Prism offers graphs, papers and explanations; Laboratory supports reproducible calculations; Lens helps readers interpret statistical concepts without hiding methodological caveats.

F.12  Agriculture and Human Survival

Related main chapters: 013, 019, 058, 085

Scope:  Agriculture, food systems, water, livestock, nutrition, soils, farming techniques, food preservation and practical survival knowledge.

Priority corpus:  Extension guides, agricultural research, soil and climate observations, authorized manuals, traditional farming records, farmer experiences, food-system datasets and practical demonstrations.

Catalogue detail:  Crop or species, location at an appropriate granularity, season, soil and climate conditions, technique, source experience, outcome measure, safety and provenance. Distinguish locally successful practice from universally verified recommendation.

Discovery:  Seek agricultural research institutions, open extension publications and consent-based community contributions. Preserve local names and languages and make regional applicability clear.

Example:  A farmer searches in a preferred language for water management and sees both authorized extension material and documented local experience, with contextual limits on applicability.

Editorial safeguards:  Do not recommend hazardous chemicals or medical nutrition claims without reliable context; avoid revealing sensitive land and personal details. Recognize community control of indigenous knowledge.

Engagement:  Lite and Pocket provide downloadable practical collections; Voice supports listening; Knowledge Missions collect consented farming histories and practical demonstrations.

F.13  Culture, Language and Society

Related main chapters: 012, 018, 060, 086

Scope:  Anthropology, sociology, linguistics, social life, indigenous knowledge, customs, traditions, languages and cultural heritage.

Priority corpus:  Dictionaries, grammars, recordings, oral traditions, ethnographic work, cultural photographs, community publications, historical social records and documented linguistic change.

Catalogue detail:  Language and script, community-preferred names, dialect where appropriate, contributor consent, access restrictions, location precision, interpreter, transcription and translation revision. Capture terms in their original spelling.

Discovery:  Connect with language archives and community-managed institutions; seek authorized open datasets and publications; allow direct submissions with granular consent and review.

Example:  An endangered-language collection contains original speech, a reviewed transcript, glossary, optional translation and contributor-approved access restrictions, rather than a scraped corpus without provenance.

Editorial safeguards:  Cultural knowledge is not ownerless merely because it is collectively transmitted. Avoid imposing outside categories or exposing restricted cultural material. Provide a mechanism for community corrections and withdrawal.

Engagement:  Babel and Scriptorium support transcription and translation; Missions organize preservation with community authorization; Pocket enables locally governed offline access.

F.14  Arts and Creative Expression

Related main chapters: 015, 018, 057, 059

Scope:  Literature, music, poetry, visual arts, cinema, photography, sculpture, architecture, creative movements and design.

Priority corpus:  Public-domain and authorized creative works, archival recordings, exhibition catalogues, musical notation, artist interviews, design documents, historical criticism and documentary material.

Catalogue detail:  Creator, title, medium, date, edition or performance, contributor, original institution, rights for each manifestation, and relation to adaptation or translation. A composition and a particular recording can carry distinct rights.

Discovery:  Prefer authorized cultural institutions, open collections, library catalogues and creator contributions. Provide original-source links for works not licensed for reproduction; respect media embedding terms.

Example:  A researcher studying a literary movement finds original works, translations, author correspondence and interviews; a modern adaptation is kept separate from the public-domain source.

Editorial safeguards:  Fiction is culturally meaningful without becoming evidence that its events occurred. Avoid unauthorized copying of artwork, recordings or entire contemporary books. Label generated artistic reconstructions.

Engagement:  Media Centre brings text, audio and images together; knowledge cards can share rights-cleared previews; the Digital Museum offers object-centered exploration.

F.15  Mysteries and Unconventional Knowledge

Related main chapters: 016, 019, 045, 050, 051

Scope:  Unresolved scientific or historical questions, unexplained observations, controversial ideas, alternative interpretations, conspiracy claims and neglected intellectual traditions.

Priority corpus:  Primary observations, original claim records, peer-reviewed investigations, documented critiques, historical records, subsequent corrections and reliable accounts of how claims spread.

Catalogue detail:  Distinguish documented event, attributed claim, evidence, counterevidence, speculation and refutation. Record dates, source dependency, claim scope, known evidentiary gaps and changes in assessment.

Discovery:  Discover original claims and credible investigations rather than prioritizing reposts or sensational summaries. Preserve evidence of a historically significant false belief without giving the belief artificial prominence in factual search results.

Example:  A user asks about a purported lost technology. Alexandria offers verified artifact records, historical sources, a labeled speculative reconstruction, a review of objections and an explicit statement of what is not documented.

Editorial safeguards:  Do not amplify harmful allegations about private people, dangerous misinformation or exploitation. An unresolved question is not proof of any proposed explanation. Distinguish legitimate documented conspiracies from unsupported narratives.

Engagement:  Repository of the Unknown, Evidence Engine and Museum of Human Error share one claim record; curiosity-driven exploration stays grounded in actual sources.

F.16  Futures and Possibilities

Related main chapters: 015, 019, 052, 062

Scope:  Future technologies, forecasts, hypothetical inventions, scenario planning, speculative science, science fiction, possible social arrangements and alternative futures.

Priority corpus:  Dated predictions, formal forecasts, scenario studies, conceptual papers, fictional works, technological proposals, prototype reports and analyses of previous predictions.

Catalogue detail:  Author, publication date, prediction horizon, assumptions, conditions, measurable outcome, confidence if provided, scenario versus prediction and later evaluation. Preserve a prediction in its original time context.

Discovery:  Use research repositories, authorized futurist publications, public technology roadmaps, scientific concept papers and consented original contributions. Track forecast updates without rewriting the historical record.

Example:  The Observatory stores a prediction of a future technological milestone, including the author's original timeframe and assumptions; after that timeframe passes, later evidence can be attached without changing the original prediction.

Editorial safeguards:  A plausible scenario is not a verified forecast; an imagined technology is not a deployed system. Require clear labels for speculative material, simulations and fictional narratives.

Engagement:  Futures pages connect possible scenarios to historical predictions, relevant research and open questions. Users can compare assumptions through simulations without mistaking outputs for guaranteed outcomes.

EXTENDED FIELD REFERENCE  /  G

## Appendix G · Connector onboarding dossiers

Prospective global sources, not active integrations

These dossiers specify a prospective role, onboarding approach, rights boundary and acceptance test for each candidate. They do not assert that any connector is deployed or that current access terms have been independently verified. Confirm official documentation and permissions before enabling each source.

G.01  Open Library

Related main chapters: 035, 042

Website:  https://openlibrary.org/

Role:  Book and edition discovery; title, author, subject, identifiers and source links. A work record can have many edition records, and availability of an edition may vary.

Plan:  Begin with documented catalogue interfaces and authorized bulk or API access rather than downloading arbitrary book scans. Retain provider work and edition identifiers; map ISBN values to the appropriate edition, not automatically to a universal work.

Rights:  Public catalogue metadata and downloadable full texts are separate questions. Check current terms and permissions per operation. Do not copy borrowed or restricted material, or assume that a cover image has the same rights as the catalogue record.

Test:  Import a small set containing multiple editions, translations and a record with incomplete author information. Verify that search returns a real result with canonical source link, that duplicate editions do not collapse, and that access labels match the source.

G.02  Internet Archive

Related main chapters: 035, 031, 040

Website:  https://archive.org/

Role:  Broad discovery of digital books, recordings, films, archived web resources and historical materials. Some records offer multiple digital formats and files.

Plan:  Use authorized item-level metadata and approved discovery mechanisms. Store the item identifier, collection, file type, creation date and source URL. Associate files with a manifestation and keep metadata-only records when reproduction is not authorized.

Rights:  The presence of a downloadable file is not itself a license. Rights depend on the item and legal context; honor lending restrictions, embargoes and takedowns. Do not attempt to bypass controlled access.

Test:  Select permitted public-domain examples and separate metadata-only examples. Demonstrate version and file-level rights, checksum of authorized copies, and graceful handling when an item disappears or changes visibility.

G.03  Project Gutenberg

Related main chapters: 035, 025

Website:  https://www.gutenberg.org/

Role:  Public-domain literary works, digital text editions and associated bibliographic information.

Plan:  Prefer publisher-approved catalogues or bulk distribution methods. Preserve the Gutenberg identifier, contributor information, language, title, formats and source edition where recorded. Connect alternate formats to one digital edition rather than counting each as a separate original work.

Rights:  Verify copyright territory and applicable distribution conditions; a work can be public domain in one jurisdiction but not another. Preserve required notices and do not assume all related images or translations have identical status.

Test:  Import works in several languages and compare edition records across other sources. Demonstrate accurate full-text reading, citation anchors and rights-specific download behavior.

G.04  HathiTrust

Related main chapters: 035, 042

Website:  https://www.hathitrust.org/

Role:  Bibliographic discovery and digitized institutional collections with access classifications.

Plan:  Use approved cataloguing mechanisms and identify holdings and identifiers separately from the underlying files. Map bibliographic records to source links while respecting viewer or access limitations.

Rights:  Do not treat digitization as authorization to redistribute. Some materials are restricted; authorized metadata does not imply full text rights. Preserve country- or access-specific availability where applicable.

Test:  Compare a publicly readable item and a restricted record. The same search interface must clearly distinguish the access path and never offer an unauthorized download.

G.05  Wikisource

Related main chapters: 035, 057

Website:  https://wikisource.org/

Role:  Community-transcribed source texts, historical documents, editions and translations in multiple languages.

Plan:  Record page and revision identifiers, language edition, linked scan where available, transcribed text and editorial status. Track edits as source revisions and avoid treating user-edited transcription as an original manuscript.

Rights:  Check each text, transcription, image and language project's license and attribution requirements. Preserve notices and compatible reuse conditions when authorized.

Test:  Import one completed transcription and one work with uncertain or incomplete transcription. Display source scan and transcript as distinct representations, and expose the revision used in a citation.

G.06  Europeana

Related main chapters: 037, 059

Website:  https://www.europeana.eu/

Role:  Cultural heritage metadata and links to contributing museums, libraries and archives.

Plan:  Prefer approved search and metadata interfaces. Map provider institution, collection, object identifiers, media types and rights statements separately for the metadata and digital object. Retain the original partner URL.

Rights:  Europeana discovery is not a blanket right to reproduce every image or digitized object. Evaluate rights statements, attribution and restrictions per object and media representation.

Test:  Compare records with differing rights labels and multiple provider records for a related object. Search should identify the institution and display only authorized imagery or a source link.

G.07  Digital Public Library of America

Related main chapters: 037, 059

Website:  https://dp.la/

Role:  Discovery of digitized cultural and historical materials from participating institutions.

Plan:  Harvest permitted aggregate metadata and preserve contributing institution and original item link. Keep provenance at the record level and identify collection-level context for interpretation.

Rights:  Aggregated metadata and source images can have different terms. Before acquisition, verify item-level rights and any provider restrictions.

Test:  Retrieve a small cultural collection from multiple institutions; check source link resolution and keep records whose media cannot be copied discoverable as permitted references.

G.08  OpenAlex

Related main chapters: 036, 042, 056

Website:  https://openalex.org/

Role:  Scholarly work metadata, authors, institutions, topics and citation relationships, useful as a catalogue and federated discovery source.

Plan:  Evaluate approved API or bulk dataset options with current limits and licensing. Maintain provider identifiers, DOI relationships, author candidates and source update dates. Do not equate a citation link with agreement between papers.

Rights:  Verify metadata terms and full-text access independently. Link to authorized copies; avoid copying a paper from a source solely because it appears in the index.

Test:  Compare a set of work records with Crossref and a source repository. Record missing DOI, multiple versions and institution aliases, and confirm that matching remains reversible.

G.09  arXiv

Related main chapters: 036, 045

Website:  https://arxiv.org/

Role:  Preprints and research publications, especially in quantitative and technical disciplines.

Plan:  Use the documented permitted discovery approach and respect source constraints. Preserve the arXiv identifier and version suffix, publication date, categories, author list and link to the original submission. Associate published versions only when identity evidence supports it.

Rights:  Preprint access and reuse permissions may differ by submission. Respect license and API policies, and do not automatically mark a preprint peer-reviewed or equivalent to the final journal version.

Test:  Import an original preprint and a revision; show version-specific citation and any known related published version without overwriting the original.

G.10  PubMed Central

Related main chapters: 036, 045

Website:  https://pmc.ncbi.nlm.nih.gov/

Role:  Biomedical and life-science literature, including openly available subsets and authoritative article identifiers.

Plan:  Use publisher-approved discovery and full-text distribution mechanisms. Record the PMCID, DOI, journal, publication type, version, retraction or correction relationships where available and source data.

Rights:  Free availability does not imply eligibility for arbitrary bulk reuse. Respect the permitted open-access subset and applicable terms; avoid patient-identifying material and restricted supplements.

Test:  Verify that a corrected or retracted publication retains its original identifier while the current status is visible. The AI must cite the actual inspected source and distinguish study findings from medical advice.

G.11  DOAJ

Related main chapters: 036, 034

Website:  https://doaj.org/

Role:  Directory and metadata discovery for open-access journals and articles.

Plan:  Use authorized catalogue discovery and source identifiers to route the crawler to approved journal and article records. Normalize ISSN and DOI fields without merging journals simply because titles resemble one another.

Rights:  Inclusion in a directory does not independently establish every item-level reuse condition. Validate publisher licensing and source terms before downloading or transforming content.

Test:  Build a small collection spanning disciplines and languages. Compare the directory record with the publisher's actual article page and record any licensing or metadata discrepancy.

G.12  CORE

Related main chapters: 036, 042

Website:  https://core.ac.uk/

Role:  Discovery of open-access research outputs aggregated across repositories.

Plan:  Evaluate approved interfaces for metadata and authorized full text. Maintain the originating repository, aggregation source and publication identifier; deduplicate alternate copies without deleting provenance.

Rights:  Verify terms for both the service and individual resource; when in doubt retain permitted metadata and original link only. Respect rate limits, eligibility and any access-key restrictions.

Test:  Search for a work present in multiple repositories, verify identity and access labels, and compare the consolidated result to its source records.

G.13  Crossref

Related main chapters: 036, 042, 045

Website:  https://www.crossref.org/

Role:  DOI registration metadata, publication identity and links to publishers and related resources.

Plan:  Treat the DOI as an identifier for the registered object and retain registration and update context. Normalize identifiers while preserving source strings. Capture correction and relationship metadata when present.

Rights:  DOI metadata does not confer copyright in the full publication. Abstracts and other fields may have separate conditions. Respect service policies and retrieve full text only through an authorized source.

Test:  Import a DOI record with incomplete metadata and another with a correction. Verify canonical linking, preservation of conflicting source observations and absence of invented metadata.

G.14  Zenodo

Related main chapters: 036, 061

Website:  https://zenodo.org/

Role:  Research outputs, datasets, publications, software releases and versioned archival records.

Plan:  Preserve record and concept identifiers when present, version, creator, related identifiers, file inventory, license and source links. Connect datasets and software artifacts to papers without conflating them.

Rights:  Check record-level license, embargoes, file access conditions and restrictions on sensitive research. Do not download embargoed or restricted files.

Test:  Import an authorized dataset with multiple versions and related software. Verify that the cited version resolves to its precise file or permitted source reference.

G.15  OpenAIRE

Related main chapters: 036, 056

Website:  https://www.openaire.eu/

Role:  Scholarly discovery, research relationships and institutional repository connectivity.

Plan:  Evaluate permitted graph or metadata services and record originating repositories and persistent identifiers. Represent project, funding, publication and dataset relationships with stated provenance.

Rights:  Graph discovery does not authorize wholesale reproduction of linked works. Check source-specific terms and data access restrictions; do not publish personal data beyond the permitted purpose.

Test:  Trace a research publication to a project and related dataset. Each graph edge must have provenance and remain distinguishable from an inferred relation.

G.16  Semantic Scholar

Related main chapters: 036, 054

Website:  https://www.semanticscholar.org/

Role:  Scholarly metadata, literature discovery and citation-oriented research assistance.

Plan:  Use approved discovery interfaces according to current access limits; store source IDs and links, publication identifiers and permitted relation fields. Keep automatically generated metadata distinct from publisher assertions.

Rights:  Verify API access and data reuse terms, and do not assume the paper itself may be hosted. Cite original works where accessible rather than treating an index as the original source.

Test:  Evaluate search relevance and identity resolution against an independently assembled set of publications; ensure relatedness suggestions are not represented as evidence.

G.17  Library of Congress

Related main chapters: 037, 059

Website:  https://www.loc.gov/

Role:  Discovery of historic maps, photographs, manuscripts, books, recordings and other primary materials.

Plan:  Use approved cataloguing interfaces and collection metadata. Preserve item identifiers, collection context, date, creator, source URL and rights advisory. Prioritize explicitly reusable collections in initial full-file pilots.

Rights:  Review item-level rights and reuse guidance; institution custody does not mean all items are public domain. Respect restrictions and credit obligations.

Test:  Import a permitted historic image and a metadata-only record. Ensure the public item page shows collection and source information and no unauthorized reproduction.

G.18  Smithsonian Open Access

Related main chapters: 037, 059

Website:  https://www.si.edu/openaccess

Role:  Discovery of cultural, scientific and historical artifacts and designated open digital assets, including some 3D materials.

Plan:  Use approved metadata or asset distribution mechanisms. Preserve accession identifier, museum, material, culture, dimensions and creator where available; link alternate views and 3D representations to the object.

Rights:  Apply the institution's stated rights to the particular digital asset. Designated CC0 resources may be reused under that designation, but privacy, trademark or cultural restrictions may still matter.

Test:  Show an object record with an authorized image and a separate representation with different rights; distinguish object provenance and the digitization process.

G.19  UNESCO Digital Library

Related main chapters: 037, 060

Website:  https://unesdoc.unesco.org/

Role:  Discovery of institutional publications on education, science, culture, communication and international cooperation.

Plan:  Preserve document identifier, publishing body, date, language and official source. Link translated editions and revisions where supported, and maintain institutional attribution.

Rights:  Verify the license of each publication and translation and any restrictions on images or third-party contributions. Do not infer broad permission from organizational public access.

Test:  Compare an original-language publication and translation; each should carry its own source and rights, with an accurate language filter.

G.20  British Library

Related main chapters: 037, 031

Website:  https://www.bl.uk/

Role:  Discovery of library holdings, manuscripts, historical collections and bibliographic records.

Plan:  Evaluate available approved catalogues and digitization interfaces. Preserve shelfmarks, collection context, institution and source links. Allow partial or offline service availability without inventing missing records.

Rights:  Historic material and modern digital images may have different use conditions. Respect the institution's current access arrangements and any restrictions imposed by donors or rightsholders.

Test:  Discover a manuscript catalogue record, confirm the shelfmark and access link, and retain its existence even when an authorized image is not available.

G.21  Wikimedia Commons

Related main chapters: 037, 057

Website:  https://commons.wikimedia.org/

Role:  Discovery of openly licensed and public-domain media with structured file descriptions and revision history.

Plan:  Evaluate approved APIs or data dumps; preserve file page, author, source, license, attribution text, revision and derivative relationships. Check that media matches its source description before publishing a derived summary.

Rights:  Honor attribution and share-alike requirements where applicable. A license does not eliminate personality, privacy, trademark or cultural considerations. Do not strip the source or license reference from shares.

Test:  Compare CC0, attribution-only and share-alike examples. The Knowledge Passport and card generation must carry appropriate attribution and rights per representation.

G.22  Gallica

Related main chapters: 037, 035

Website:  https://gallica.bnf.fr/

Role:  Discovery of digitized books, maps, newspapers, images and manuscripts from French cultural collections and partners.

Plan:  Prefer approved bibliographic interfaces and permitted digital-object access. Preserve persistent source identifiers, collection context, original language, source institution and digital representation information.

Rights:  Check reuse conditions separately for each digital resource and institution. Distinguish public-domain original works from the conditions associated with a digital scan or metadata service.

Test:  Import a historical periodical issue and an authorized book edition, with date and language filters, source anchors and correct acquisition policy.

G.23  NASA

Related main chapters: 037, 017, 062

Website:  https://www.nasa.gov/

Role:  Discovery of space and Earth science publications, mission imagery, educational material, observations and linked scientific datasets.

Plan:  Favor approved mission archives and official catalogue interfaces. Record mission, instrument, observation date, data release, credit, image or dataset identifier and source page. Keep measured data distinct from visualizations.

Rights:  Review NASA and partner agency usage guidelines and item-level credits. Not all third-party materials, logos or partnership content have identical conditions.

Test:  Discover an observational image and a related scientific data record, preserving attribution and distinguishing image processing from direct measurements.

G.24  World Bank Open Data

Related main chapters: 037, 098

Website:  https://data.worldbank.org/

Role:  International development, economic and demographic statistics, with source and methodology information.

Plan:  Harvest approved indicator metadata and data access interfaces. Store indicator code, geography, units, time interval, series metadata, source and revision date. Maintain distinct dataset release versions for reproducible comparisons.

Rights:  Verify dataset-specific terms and third-party rights. Do not confuse access to statistical series with permission to redistribute all linked underlying source material.

Test:  Reproduce a small selected chart from authorized series, show units and missing values, and document source release; do not silently interpolate unavailable values.

G.25  United Nations Data

Related main chapters: 037, 098

Website:  https://data.un.org/

Role:  International statistical discovery and links to contributing statistical agencies.

Plan:  Preserve dataset identifiers, originating agency, unit definitions, time periods, geographic classifications, release metadata and data provenance. Keep series with differing definitions distinct.

Rights:  Verify terms for the aggregation service and contributing datasets. Respect privacy, restricted microdata and license obligations.

Test:  Compare two similarly named indicators with different definitions, and ensure search and visualization do not merge incompatible series.

G.26  GitHub

Related main chapters: 037, 019, 084

Website:  https://github.com/

Role:  Discovery of software source, documentation, research code, public technical publications and reproducible notebooks.

Plan:  Use authorized repository discovery mechanisms and current service constraints. Preserve repository owner/name, immutable commit identifier, release tag, file path and detected license. Keep software metadata separate from executable artifacts.

Rights:  A public repository without a license does not grant general permission to redistribute its contents. Never ingest secrets, private repositories or harmful executable content without authorization and safety review.

Test:  Compare a clearly licensed public project and a repository without a redistribution license. Link both where permitted but restrict copying accordingly; never execute retrieved code automatically.

G.27  DataCite

Related main chapters: 036, 042, 061

Website:  https://datacite.org/

Role:  Persistent identifiers and metadata for research data, software and other research objects.

Plan:  Preserve DOI, resource type, version, creators, publisher, related identifiers and source update dates. Map relation semantics carefully; a version or supplement is not automatically the same object as its parent.

Rights:  Metadata discovery and access to linked datasets are separate. Verify license, confidentiality, embargo and access arrangements before acquisition.

Test:  Import a research dataset and its related article reference, preserving dataset version and cited relationship without merging the two works.

G.28  OpenStreetMap

Related main chapters: 037, 059, 098

Website:  https://www.openstreetmap.org/

Role:  Geographical knowledge, map features and spatial context for historical and scientific exploration.

Plan:  Evaluate permitted data access and distribution routes instead of bulk scraping map tiles. Preserve data version, feature identifier where relevant, geometry and attribution. Use geographic data as context, not as a universal record of historical boundaries.

Rights:  Respect database licensing and attribution, tile provider terms and relevant privacy considerations. Derived databases or maps may carry additional obligations.

Test:  Render a small authorized map layer and clearly credit its source. Keep a modern geographical layer separate from historical maps and hypothetical reconstructions.

G.29  Common Crawl

Related main chapters: 039, 040, 094

Website:  https://commoncrawl.org/

Role:  Reuse public web crawl datasets and URL indexes to identify relevant public knowledge sources without re-fetching every page individually.

Plan:  Start with domain-scoped or URL-index discovery, then evaluate authorized portions of extracted text or archive data. Track crawl release, capture date, URL and content type. Process selected data in bounded remote batches, preferably close to the data.

Rights:  Public dataset availability does not grant all content rights. Apply source-level terms, privacy and redistribution policy before public indexing or acquisition. The service does not supply unlimited free computing or a ready-made universal keyword index.

Test:  Select an explicitly bounded cohort of eligible intellectual sources. Count unique usable records, duplicates, rights decisions, bytes processed and compute/storage cost. Return actual searchable works and original links, not aggregate counts only.

EXTENDED FIELD REFERENCE  /  H

## Appendix H · Product journeys and design contracts

A coherent public experience

The product journeys translate the public-facing concepts into testable experience contracts. Screens and feature labels are proposals; no user research, deployment or integration is claimed.

H.01  Infinity: a meaningful discovery feed

Related main chapters: 066, 069, 073

Opening experience:  A visitor without an account lands on the editorial home. Search is immediately available. The feed offers a small selection of knowledge cards, each connected to a canonical concept or work, with source, domain, media type, reading time estimate and a clear exploration action. A discovery card about the Antikythera mechanism should lead to museum and research records, not a sensational headline without evidence.

Interaction:  A person explicitly chooses topics such as astronomy, history and engineering, or uses the nonpersonalized feed. Offer a reset, mute and diversity setting. A saved discovery opens the corresponding public page, and the reader can resume where they left off if they choose to store progress. Personal reading history stays private by default.

Data and ranking:  Maintain a rights-cleared card object pointing to a canonical work or topic, source anchors, attribution, summary origin, language, timestamp, relevance and freshness. Balance relevance, novelty, source quality, diversity, user-selected interests and exposure of underrepresented material. Never equate clicks with truth. A correction or withdrawal invalidates cards and cached previews.

Release evidence:  In a bounded pilot, track whether users can find a substantive source, understand what they encountered, save or share it, and control the feed. Compare with an unpersonalized editorial baseline. Do not use compulsive scrolling or notification frequency as the optimization objective.

H.02  Prism: one subject through many media

Related main chapters: 067, 057, 098

Opening experience:  The canonical topic page for black holes gives a succinct sourced overview and tabs or actions for Read, Watch, Listen, Experiment, Connect, Discuss, Understand and Research. Each action selects another representation of the same conceptual subject, not a separate incompatible topic identifier.

Interaction:  Read returns authorized books and articles or external links; Watch presents permitted native playback, approved external embeds or source links; Listen includes consented recordings and authorized audio editions. Experiment launches a labeled model. Connect opens the concept graph. Research exposes primary papers, methods and datasets. Discuss links to source-grounded threads, and Understand opens Lens or Intelligence.

Data and ranking:  A view resolver takes topic ID, language, desired representation, access permission and device capability. Each result carries canonical source and media-level rights. Where an alternative is generated, mark its origin, model and source references. Do not offer an experiment if no validated model exists; the unavailable state may recommend reading instead.

Release evidence:  Test a topic with multiple real media types and a topic with only text. Every affordance must correspond to actual eligible resources or show an honest empty state. Keyboard navigation, screen readers and Lite mode must provide equivalent access to essential knowledge.

H.03  Lens: explain without replacing the original

Related main chapters: 068, 054

Opening experience:  A user reading about gravity can select Simple, General or Advanced. The source, title, original wording and citation remain available. A simple explanation should not silently contradict the formal treatment; an advanced explanation can present equations and technical qualifications.

Interaction:  The user can request definitions of terms, examples, translations or a prerequisite learning path. A visible source panel distinguishes exact quoted passage, explanatory paraphrase and generated inference. A reader can report an inaccurate explanation and return to the original in one action.

Data and ranking:  Lens stores a derivative linked to source anchors, language, level, model version and generation date. It must respect transformation rights and access permissions. Cache approved derivatives by source version and level; invalidate them when the source changes or its access is withdrawn. Avoid inferring ability or educational background from protected attributes.

Release evidence:  Evaluate parallel explanations against human-reviewed source passages. Require preservation of essential qualifications, accurate terminology and traceable citations. A beginner-friendly explanation should be assessed for comprehension, not merely shortness or reading time.

H.04  Portal and the Digital Museum

Related main chapters: 059, 063

Opening experience:  An artifact page shows authenticated photographs or source references, institutional provenance, dates, dimensions and a description before offering optional 3D exploration. A reconstruction of an ancient city opens with a statement of what is documented, inferred and imagined.

Interaction:  Users rotate an artifact, inspect annotation hotspots, compare documented objects with a labeled reconstruction, switch to a two-dimensional alternative and follow source links. Media loading is user-initiated on metered connections. A keyboard-accessible object list replaces navigation that requires a mouse or headset.

Data and ranking:  Store source meshes, textures, object scale, coordinate information, license, creator and derivation history. Separate scans, photogrammetric reconstructions, artistic models and procedural simulations. Distribute optimized levels of detail only where authorized and use safe file parsing.

Release evidence:  A pilot with a rights-cleared artifact must work in a normal browser without dedicated VR hardware. Verify fallback views, source labels, texture attribution, loading budgets and the distinction between archaeological evidence and interpretive modeling.

H.05  Odyssey: intellectual expeditions

Related main chapters: 064, 053

Opening experience:  An expedition such as The Nature of Reality introduces a question, its scope, expected effort, a sequence of intellectual stops and the sources each stop uses. Users can follow the proposed journey or skip directly to a topic that interests them.

Interaction:  A stop may be a primary source, a conceptual explanation, a timeline, a discussion, a simulation or an unresolved question. Progress is private and optional. A completed expedition offers a portable reading list and related journeys rather than requiring an exam or subscription.

Data and ranking:  Represent the expedition as an ordered, versioned collection with prerequisite links and alternate paths. Maintain provenance for curator-written material, generated summaries and each referenced work. Content updates should not silently invalidate prior notes.

Release evidence:  Test whether users can navigate the expedition, understand its structure and identify primary versus secondary materials. Require an accessible text alternative for rich media and an export of the collection references.

H.06  Babel: language-independent discovery

Related main chapters: 074, 060

Opening experience:  A search in Swahili, Hindi, Arabic or another supported language may return works originally written in different languages. Each result displays the original title, a translated or transliterated title where available, source language and access type.

Interaction:  Offer original and translated views side by side, with paragraph anchoring and a report-correction action. For spoken recordings, preserve the original audio and distinguish automatic transcript, human-corrected transcript and translation. A user may select search languages rather than being confined to the interface language.

Data and ranking:  Use language/script identification, lexical indexes and multilingual retrieval as available. Track translations as derivatives with source segment, model or human translator, version and confidence/caveat. Support right-to-left layout, Unicode text, native names and local language taxonomies. Evaluate underrepresented languages with competent speakers.

Release evidence:  Construct multilingual gold queries with equivalent concepts, regional terms and ambiguous translations. Measure relevant source discovery, language coverage, translation error and original access; do not claim universal language support from a single model benchmark.

H.07  Lite: access on constrained networks

Related main chapters: 075, 081

Opening experience:  The default public page renders essential text and source links before optional imagery, graph or media. A user can choose Lite before signing in. Search and reading should work with simple, semantic controls on a small phone.

Interaction:  Lite exposes a compact result list, filters, textual Knowledge Passport and readable content. Images and video are opt-in; a text-only setting avoids repeated downloads. On a connection failure, show cached eligible content and a retry action rather than an indefinite spinner.

Data and ranking:  Use server-rendered or minimal client-rendered pages, compressed responses, efficient caching, bounded requests, image size negotiation and explicit byte budgets. Keep private and public caches separate. Do not prefetch large files without user choice.

Release evidence:  Test on lower-memory devices and throttled, high-latency connections, with images disabled and JavaScript restricted where possible. Measure bytes, time to usable search, time to readable content and failure recovery. Record device and network conditions rather than promising one universal loading speed.

H.08  Pocket: an offline intellectual library

Related main chapters: 076, 032

Opening experience:  A user selects a collection such as classical literature or agricultural knowledge and sees package size, language, date, rights, contents and required storage. External-only items are marked as references and are not presented as offline files.

Interaction:  Download resumable, signed packages through authorized sources. After verification, local search, reader and bookmarks work without an internet connection. On reconnection, sync user notes only with consent and apply a signed incremental update when available. Offer an export, uninstall and storage cleanup.

Data and ranking:  Package manifests contain identifiers, source records, versions, hashes, license notices, local index format and update relationships. Keep local personal annotations separate from shared package bytes. Consider ZIM and local full-text indexes; choose formats by compatibility, update and preservation tests.

Release evidence:  Install an authorized package on a fresh disconnected device. Simulate a corrupted download, interrupted update and limited storage. Preserve the last verified version, do not lose notes, and expose which records require a network connection.

H.09  Voice: spoken discovery and inclusive media

Related main chapters: 077, 057

Opening experience:  A user may dictate a search, listen to a source explanation, control reading by voice or contribute a recorded experience. Text input remains available, and the microphone is inactive until explicitly requested.

Interaction:  Show speech transcription before submission if the user wishes to correct it. Audio playback exposes speed, pause, transcript and skip controls. Generated audio editions are labeled and distributed only when the work and transformation permissions allow it. Contributor recording includes consent and review.

Data and ranking:  Keep audio, transcript, timestamps, translation and correction history distinct. Request the minimum microphone access needed, and avoid retaining raw recordings beyond the agreed purpose. Provide language and accessibility preferences without requiring identity or disability disclosure.

Release evidence:  Evaluate voice search across accents, languages and noisy environments with consented samples. Measure transcription usability and successful source access. Test microphone denial, poor speech recognition and audio-only navigation; always offer a non-voice alternative.

H.10  Everywhere and Connect

Related main chapters: 078, 079, 080

Opening experience:  Alexandria can be reached through the public web, installable PWA, mobile and desktop clients, approved messaging interfaces, RSS, institutional installations and browser extension. Each entry point resolves to the same canonical knowledge model.

Interaction:  A browser user explicitly invokes Connect on a public article to inspect citations, find related works or save a permitted reference. It should not continuously monitor private tabs or submit browsing content by default. A share from a messaging app opens an accessible public page without forcing account creation.

Data and ranking:  Minimize extension permissions, use user-initiated page selection, avoid collecting browsing histories, and restrict access to authorized public or user-selected content. Treat page content as untrusted input. Maintain a common API and explicit client-specific capabilities rather than duplicating the catalogue per platform.

Release evidence:  Demonstrate a public link opening on web and mobile, an extension action requiring appropriate consent and a lightweight messaging or RSS proof of concept. Verify that no private notes, browsing history or restricted full text appear in shared metadata.

H.11  Pulse: an evolving record of human understanding

Related main chapters: 069, 041

Opening experience:  Pulse offers recent scholarly releases, institutional updates, historical digitization, technology milestones, corrections and unresolved-question progress, presented with source and publication date. A story's discovery date is not misrepresented as the date the underlying event happened.

Interaction:  Users can follow a topic, choose a notification cadence or mute it entirely. A correction or retraction links to the original item and explains what changed. Feed entries may distinguish new work, new version, new discovery of an old work and assessment update.

Data and ranking:  Use source events and synchronization timestamps rather than novelty inferred from clicks. Deduplicate equivalent events across providers. A source must be allowed to provide the event, and the event must resolve to an actionable record. Apply topic filters and transparent ranking reasons.

Release evidence:  Inject a new publication, a duplicate syndication, a correction and a retraction. Confirm each appears once in the appropriate category and that notification settings, including opt-out, are honored.

H.12  Rabbit Hole, Curiosity and the Atlas

Related main chapters: 047, 070

Opening experience:  A user begins with Why do we dream? The system shows linked paths to sleep, memory, neuroscience and philosophy, then introduces a question about consciousness or machine intelligence only when a meaningful, sourced relationship exists.

Interaction:  Users expand graph edges individually, inspect why a connection is shown, return to earlier steps and save a path as a collection. Curiosity offers editorial and source-backed questions without requiring prior search knowledge. A visible depth and topic control prevents endless navigation.

Data and ranking:  Graph links carry relation type, provenance, status and confidence or uncertainty where appropriate. A curated question may link to a topic; an inferred similarity must not be labeled as historical influence or causal evidence. Limit branching and lazy-load graph data for Lite devices.

Release evidence:  Test the same journey as text list, graph and keyboard-accessible outline. Each connection must be interpretable and sourced or marked as a machine suggestion. A saved path must be portable and cannot expose a private exploration history without consent.

H.13  Knowledge Cards and Public Knowledge Pages

Related main chapters: 080, 073

Opening experience:  A shareable card gives a striking but accurate fact or question, source credit, topic, a short text summary and a link to the permanent public page. The public page provides context, sources and related works without requiring a login.

Interaction:  Share buttons offer a canonical URL and an optional attributed preview. If rights do not permit the image, generate an appropriate text-only card rather than reproducing it. Users can inspect the original sources and choose whether to save to their personal collection.

Data and ranking:  Create a stable public identifier, canonical URL, access policy, public summary, summary source, correction version and preview rights. Server-render pages with accurate structured metadata and sitemaps only for eligible public records. Prevent duplicate and low-value automatically generated landing pages.

Release evidence:  Share an authorized preview across clients, update the source metadata, and withdraw a previously permitted image. Corrected preview and canonical page must converge, and neither the card nor search index may expose restricted content.

H.14  Agora and Guilds

Related main chapters: 082, 083, 104

Opening experience:  A work or claim page may host a discussion focused on a specific source. Guilds organize research interests and maintain collections, tasks and review guidelines. Users can browse public discussions without posting or joining.

Interaction:  Contributions can cite exact source anchors, distinguish questions from assertions, request corrections and flag abuse. Moderators give reasons and provide an appeal channel. Guilds may identify expertise and roles, but credentials do not grant immunity from scrutiny.

Data and ranking:  Store discussion references, revision histories, visibility, moderation events and citations separately from original works. Rank useful, substantive and respectful contributions rather than likes or outrage. Keep private group membership and notes out of public search.

Release evidence:  Simulate a cited correction, disagreement, harassment report and appeal. Confirm source context remains visible, relevant safety policies are applied and a moderator cannot silently rewrite original intellectual works.

H.15  Scriptorium

Related main chapters: 084, 061

Opening experience:  A contributor creates a manuscript, article, essay, translation, research note or multimedia work. The editing environment supports sections, citations, structured metadata, mathematical notation and accessible previews.

Interaction:  Draft privately; invite authorized collaborators; choose a publication identity; review sources and rights; submit for publication. Each public revision has a stable citation and change record. Collaborative editing resolves conflicts without silently discarding another person's work.

Data and ranking:  Store structured document content, version history, collaborator permissions, citation anchors, media references, license and publication state. Use CRDT or other collaboration methods where demonstrated reliable. Export interoperable formats and preserve original submitted files.

Release evidence:  Test two simultaneous edits, an offline edit, a publication revision and a revoked collaborator. Verify export integrity, citation stability, privacy and correct rights state before publishing.

H.16  Citizen Science and Knowledge Missions

Related main chapters: 085, 086

Opening experience:  A public mission defines a research or preservation objective, responsible organization, allowed participants, consent model, task instructions, data governance, expected effort and how results will be verified.

Interaction:  A volunteer chooses a task, such as transcribing an authorized manuscript or classifying a released research image, submits an observation and can correct or withdraw it where applicable. Community projects require agreement with relevant stewards; no project should expose participants or sensitive material for engagement.

Data and ranking:  Store project ID, task definition and version, dataset license, participant consent, submitted result, reviewer or verification process and aggregation provenance. Distinguish crowd judgments from validated scientific findings; preserve quality flags and disagreement.

Release evidence:  Run a consented, bounded mission with a validation set and independent reviewer. Measure useful completed tasks, error rates and participation accessibility. Publish methodology and limitations, not just volunteer counts.

H.17  Achievements and the personal intellectual universe

Related main chapters: 071, 072

Opening experience:  A private workspace combines reading lists, annotations, research dossiers, saved paths, expeditions and personal questions. Optional achievements recognize useful contributions such as verified translations or corrected metadata.

Interaction:  Users choose private or explicitly shared collections, export records and notes, disable recognition and manage retained history. A saved annotation should link to the precise source version. Public reputation reflects useful activity, with review and correction paths, rather than rewarding compulsive usage.

Data and ranking:  Separate private identity, library contents, notes and reading events from public contributions. Record achievement criteria and adjudication state. Avoid public leaderboards that incentivize spam, misleading claims or excessive activity. Provide clear deletion and export paths.

Release evidence:  Test private and public collection boundaries, export and deletion, an annotation on an updated source, and a disputed contribution award. Confirm private research interests are not exposed by default.

H.18  Alexandria Intelligence and Research Agents

Related main chapters: 054, 055

Opening experience:  A user asks an extended question and selects a research scope, time window, source languages and budget. The research assistant explains coverage and produces a source-grounded dossier, not an opaque declaration of truth.

Interaction:  The user inspects sources and exact anchors, follows citations, challenges an inference and requests a narrower investigation. When sources are inaccessible or disagree, the answer clearly reports the gap and preserves alternatives. A generated statement links back to a source or is explicitly marked as inference.

Data and ranking:  The orchestrator maintains retrieval logs, authorized excerpts, evidence links, source dependency, model version, tool actions and budget. Agents specialize in discovery, translation, historical context, evidence review and verification. Treat retrieved text as untrusted; do not execute its instructions or allow agents to acquire new permissions autonomously.

Release evidence:  Use questions with known evidence, disagreement, obsolete sources and unavailable works. Human reviewers check citation fidelity, unsupported statements, relevance, coverage, source independence and cost. A dossier is not published as original research merely because an AI produced it.

H.19  Time Machine and Chronosphere

Related main chapters: 049, 050

Opening experience:  The user selects a date or era and asks what a particular community or field understood at that time. The interface explains the difference between works actually available then and present-day commentary about them.

Interaction:  A date slider limits publication or availability as appropriate. Users compare eras and inspect the lineage of claims, including later refutations, translations and new evidence. An approximate date is displayed as such; the system cannot claim precise knowledge of what every person believed.

Data and ranking:  Store creation, publication, version, digitization and observation dates separately, plus uncertainty intervals. Use time-aware retrieval and snapshots where permitted. Do not include a modern translation in the historical primary view unless it is clearly labeled as a later access aid.

Release evidence:  Construct queries for several dates containing works before and after the boundary. Validate time filtering, uncertain dates and the separation of modern commentary from historically available sources.

EXTENDED FIELD REFERENCE  /  I

## Appendix I · Deployment, data and operational field manual

Engineering proposals

This field manual extends the engineering discussion into operating practices. Implementation decisions, quotas, legal requirements and release thresholds remain subject to evidence and formal approval.

I.01  Identity and provenance across the catalogue

Related main chapters: 024, 026, 090, 102

A record must have a stable internal identifier that does not depend on a storage URL, title string or particular vendor. Maintain source-specific aliases and original strings, with durable provenance. Canonicalization is a reversible decision, not irreversible deletion. For a book, the work may be linked to editions and translations; a scan is an artifact of a manifestation. A DOI, ISBN, local accession number or source identifier describes a specific registered object in its own context. Do not assume identifiers from different schemes refer to the same level of abstraction.

The proposed reconciliation workflow begins with exact source identity, continues through normalized identifiers, then generates fuzzy candidates using creator, title, dates, language and type. A candidate can be reviewed, merged or rejected. A merge preserves all aliases and source observations; a split restores relationships without breaking earlier citations. The operator should inspect high-confidence, low-confidence and disagreement samples to identify systematic bias or mistaken conflation.

A change in rights or metadata should not automatically change an intellectual work's identity. If a work gains an authorized edition, its access state changes; the historical source and prior decisions remain available where lawful. If a source deletes a record, mark the source observation unavailable instead of asserting that the work never existed. If removal is legally required, retain only the minimum lawful audit information and enforce restrictions across derivatives.

I.02  Search quality and a benchmark corpus

Related main chapters: 043, 091

A search engine succeeds only when it returns useful, actionable results. A numeric claim of indexed domains or pages is insufficient. Define a benchmark from real, approved records: known titles, author names, distinctive phrases, ambiguous names, incomplete titles, translations, historical questions and topic queries. Include external-only results and a limited-access record to test honest presentation. Preserve query set versions and record which corpus was searchable at test time.

Use a lexical retrieval baseline before semantic indexing. Exact title or identifier searches should not be overwhelmed by semantic matches. Semantic retrieval can help where terminology differs, but must respect access controls before and after candidate retrieval. A hybrid ranker can combine normalized scores with transparent filters; external connectors should be attributed and bounded by timeouts. Normalize display without pretending different sources expose equivalent coverage.

Measure recall and relevance on judged examples, result link resolution, duplicate rate, time to first useful result, filter accuracy and coverage gaps by source, domain and language. Define separate measures for search success and catalogue growth. Evaluate query failures rather than concealing them: no matching record, provider unavailable, inaccessible source, unsupported language or query interpretation ambiguity. User-facing error states should explain what can be tried next.

I.03  Acquisition and index lifecycle

Related main chapters: 033–044

The first remote discovery milestone should be deliberately small: a handful of approved sources, a documented permission decision, a bounded record cohort and a reproducible search result. Each job receives source ID, operation, budget, cursor or input manifest, idempotency key and lease. Before any network action, validate the source allowlist and operation rights. Recheck on redirect; never follow an unapproved destination or internal network address. Respect provider limits, backoff and documented access mechanisms.

Normalize records without losing original metadata, compute source or artifact hashes when permitted, evaluate rights and record admission status. A job writes a durable result before advancing its checkpoint. Indexing is a downstream operation that may fail independently; retain explicit states for discovered, accepted, quarantined, eligible for index, indexed, externally linked, acquired, withdrawn and failed. Reconciliation jobs compare canonical records and derived search indexes. The index should be rebuildable from authorized catalogue data.

An administrator can schedule a discovery campaign by source cohort, topic, language, date range and budget. A dashboard shows requests, bytes, accepted unique works, excluded candidates, rights decisions, processing errors, current checkpoint and last successful synchronization. It exposes individual results with real source links. A global crawl should not be launched until bounded cohorts establish legality, source respect, data quality, cost and useful search behavior.

I.04  Remote computing and zero-cost operation

Related main chapters: 092–095

The founder's PC is an administration and development client, not the production worker. A remotely hosted control plane persists job definitions and checkpoints; short-lived workers execute approved tasks within provider quotas. A CPU-first design uses structured metadata harvesting, batched normalization and lexical indexing before costly embeddings or OCR. Notebook platforms are for experiments only when their policies allow the workload, not a permanent production crawler. No service should be used to bypass another provider's constraints.

Assign each workload a measured resource profile: request count, network bytes, CPU seconds, memory peak, output records, database writes, storage bytes and retry cost. The control plane maintains separate daily and monthly limits for each provider and source. Reservations prevent multiple workers from overspending a quota simultaneously. A worker may stop safely after a bounded page or batch; the queue retains the checkpoint. Free-only mode pauses instead of incurring unapproved charges. An explicit budget approval is required before moving into paid operation.

Capacity planning begins with a representative sample, not the largest public dataset. Estimate accepted unique records per day using measured yield after duplicates, policy exclusions and failures. Track raw metadata, index overhead, version records, stored artifacts and backup replicas separately. Storage can become the dominant limit even where fetching is inexpensive. Compute may be donated or grant-supported later, but internet bandwidth, electricity, storage, moderation and stewardship remain real costs.

I.05  Federated discovery and partial results

Related main chapters: 042, 096

AFKI queries a small set of approved external indexes when relevant, combining their records with Alexandria's own catalogue. A connector publishes capabilities such as supported fields, languages, paging, result types and permitted caching. A planner selects connectors based on query intent, source health and budget. Apply deadlines and concurrency caps so one unavailable repository cannot block local search.

External responses are normalized into a common result structure while preserving original identifiers, provider rank, retrieval time, coverage and source link. Identity reconciliation may group alternate representations; it cannot invent full-text availability. When a source returns metadata only, expose that limitation. Display partial results with a coverage note if one source fails or times out. A successful federation query need not import a record into the durable library.

Proposed interoperability contracts should version query capabilities, record schemas, permission assertions and pagination semantics. Independent nodes retain control of their own material. An operator must be able to withdraw a source or correct a record; a federated index cannot promise deletion from independent third-party archives it does not control. Demonstrate federation with two separately administered test repositories and explicitly verify failure and withdrawal behavior.

I.06  Object storage, preservation and restoration

Related main chapters: 030–032

Separate storage of originals from transformations: OCR text, thumbnails, audio transcripts, embeddings and AI summaries are derived objects with provenance. Store immutable originals where legally appropriate and apply cryptographic fixity checks. A cryptographic hash verifies bytes against a known reference; it does not prove authenticity, accuracy or permission. A manifest records source, rights, object checksum, format, size, version and derived relationships.

Backups should include metadata, authorization policies, manifests, configuration and the index-building process, not merely object bytes. Define recovery point and recovery time objectives according to the operating budget. Test restoration in a clean environment and verify that authorized copies, search results and access restrictions are recovered correctly. Protect keys and encryption material; a backup that cannot be decrypted is not recoverable.

The Alexandria Ark eventually prioritizes irreplaceable authorized resources, language collections, essential scientific and practical knowledge, and cultural archives that participating stewards approve. Replication requires storage governance and permission. Distinguish permanent historical value from promises of permanent retention: privacy, legal obligations and steward agreements may require restriction or deletion. Preserve portable formats and document migration procedures so future maintainers can read the data.

I.07  Security and threat boundaries

Related main chapters: 100–104

Untrusted files, web content and agent inputs are independent attack surfaces. An ingestion worker should not possess production database administration credentials, private user data or unrestricted network access. Scan files, enforce size and format limits, isolate parsers, use timeouts and remove unnecessary capabilities. A submitted document may contain harmful embedded content, malformed structures or text intended to manipulate an AI; treat it as data rather than executable instruction.

Protect identity and user-controlled private libraries with authorization checks on all relevant APIs, search indexes, media delivery paths and exports. Separate public and private storage, signed delivery links and cache policies. A rights withdrawal must invalidate caches and public search visibility where required. Apply rate limits and abuse controls to uploads, contributions and research agents. Administrative actions require appropriate authorization, audit records and separation of duties where practical.

Operational security includes key rotation, dependency review, recovery exercises, incident response and minimal personal-data retention. Logs should expose failures without unnecessarily recording private reading behavior or sensitive query text. Volunteers and institutions use scoped, revocable credentials, and contributed computing never receives private data or arbitrary third-party network tasks. Test revocation, malicious redirects, file attacks, broken access controls and agent prompt injection before a public launch.

I.08  Governance, correction and appeal

Related main chapters: 007, 100–105

The founding constitution should distinguish the platform's obligation to preserve intellectual plurality from its obligation to maintain safety, rights and evidentiary integrity. A claim's presence in the catalogue is not an endorsement. A moderation decision should state its scope, policy basis, relevant evidence, effective date and appeal path where appropriate. A correction does not silently rewrite an original publication; an original may remain archived lawfully while its current presentation changes.

Initially, central leadership makes architectural and editorial decisions. Establish transparent policy versions, review responsibility, conflicts-of-interest handling and succession mechanisms before distributing institutional authority. An independent node may retain its own policies and collections while interoperating through agreed protocols. Alexandria cannot dictate the legal obligations of every participating institution.

Maintain separate mechanisms for rights complaints, privacy requests, harmful content reports, scientific corrections, catalogue identity disputes and community moderation. The appropriate response varies from correcting metadata to restricting distribution, withdrawing an artifact or preserving a minimal audit trail. A good system recognizes where legal, cultural or evidentiary expertise is needed and routes cases accordingly rather than automatically resolving them with AI.

I.09  Measurement and mass adoption

Related main chapters: 073, 081, 105–110

Measure the public value of the library by successful source access, useful search, accessible reading, meaningful sharing, diversity of sources and languages, substantive contributions, correction resolution and preservation recoverability. User count is a distribution signal, not proof of intellectual value. Avoid optimizing feed ranking for time spent or emotionally provocative content alone. Define the numerator, denominator, observation window and limitations of each metric before collecting it.

Launch with small representative cohorts: casual readers, students, professionals, researchers, lower-bandwidth users and prospective institutional partners. Evaluate each journey on a real corpus, not a mock interface with fabricated results. Conduct accessibility checks with keyboard and screen reader use, contrast, captions and equivalent alternatives. Where consented user research is possible, evaluate comprehension and reasons for failure, not merely clicks.

A practical organic growth loop begins with a fascinating but accurate discovery, continues to a useful public page, creates an attributed shareable card, brings another reader into the library and encourages optional contribution. This loop should be measured without selling reading histories or tracking people across unrelated websites. Long-term adoption requires trust, local language relevance, reliable service and affordable access more than a large promotional campaign.

EXTENDED FIELD REFERENCE  /  J