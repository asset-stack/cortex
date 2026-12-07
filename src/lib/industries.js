// Industry profiles for proposals (docs/PHASE2.md §63): AssetStack's standard proposal written for each market it sells
// into, and the application it's bought for there: the words for what is managed (homes, assets, sites, buildings …),
// what that buyer needs, the questions they ask, what they get and the integrations they run. standardDoc() turns a
// profile into a proposal's cover and sections (src/lib/proposalDoc.js); industryOf() picks one from a company's or
// deal's Industry (free text). Generic wording only: a client's own text lives in a proposal template, never here.

const P = (key, label, match, o) => ({ key, label, match, ...o });

export const INDUSTRIES = [
  P('council', 'Local government', /council|shire|local gov|municipal|city of|lga|government \(local\)/i, {
    application: 'infrastructure asset management', one: 'asset', many: 'assets', portfolio: 'the council’s roads, buildings, parks, drainage and fleet',
    unit: 'asset', systems: 'your corporate system and GIS', planWords: 'a long-term financial and capital works plan',
    headline: 'One live record for every council asset',
    needs: [
      ['Condition data you can defend', 'One inspection standard across roads, buildings, parks and drainage, ready for audit and revaluation.'],
      ['Capital works that follow the data', 'A 10- to 20-year capital works program built from condition and remaining life.'],
      ['Faster field capture', 'Inspectors capture by camera and voice, on phone or tablet, even out of coverage.'],
      ['Revaluation and reporting', 'Registers and condition data in the shape the auditors and the finance team need.'],
      ['Works with what you run', 'Connections into your corporate system, GIS and works management.'],
    ],
    questions: [
      ['Revaluations\nCan it support our next revaluation?', 'Yes. Condition, useful life and replacement cost sit with every asset and export in the format your valuers use.'],
      ['Asset classes\nCan it handle roads, buildings, parks and drainage?', 'Yes. Each class has its own hierarchy and inspection standard in one register.'],
      ['GIS\nWill it connect to our GIS?', 'Yes. Assets keep their location and sync with your GIS layers.'],
      ['Capital works\nCan it produce our long-term capital works plan?', 'Yes. Renewals are forecast from condition and remaining life and rolled up by year and class.'],
    ],
    stackAi: 'which bridges need renewal in the next five years?',
  }),
  P('housing', 'Community housing', /housing|homes|tenan|social|affordable|community housing|build.to.rent|btr/i, {
    application: 'property and tenancy asset management', one: 'home', many: 'homes', portfolio: 'your homes across the portfolio',
    unit: 'home', systems: 'your housing management system and Microsoft 365', planWords: 'a standard maintenance plan and a 20-year capital plan',
    headline: 'One live record for every home',
    needs: [
      ['Inspections that do not depend on who goes', 'One standard for every assessor, every region and every cycle.'],
      ['Faster capture in the field', 'Camera and voice instead of typing.'],
      ['A clear migration path', 'Existing notes, files and photos moved across, with known cost, time and process.'],
      ['One standard maintenance plan', 'The same plan template for every home, produced by the platform.'],
      ['Tenancy condition reports by phone', 'Move-in and move-out reports captured on site in minutes.'],
    ],
    questions: [
      ['Consistent inspections\nHow do we make results consistent between assessors?', 'Every assessor grades against the same Standards Library, and Condition Drift flags grades that differ between assessors or cycles.'],
      ['Tenancy reports\nCan move-in and move-out reports be done by phone?', 'Yes. Reports are captured on a phone with photos and linked to the home’s record.'],
      ['Data migration\nWhat does moving our properties cost?', 'Included in onboarding at no extra cost, mapped and loaded region by region.'],
      ['Maintenance plans\nCan the platform produce one standard plan?', 'Yes. Every home gets a plan from the same template, rolled up into a 20-year capital plan.'],
    ],
    stackAi: 'which houses need roof replacement in the next five years?',
  }),
  P('water', 'Water and utilities', /water|utilit|sewer|wastewater|irrigation/i, {
    application: 'network and treatment asset management', one: 'asset', many: 'assets', portfolio: 'your pipes, pumps, reservoirs and treatment plants',
    unit: 'asset', systems: 'your GIS, SCADA historian and maintenance system', planWords: 'a risk-based renewals plan',
    headline: 'One live record for every network asset',
    needs: [
      ['Risk-based renewals', 'Likelihood and consequence of failure on every asset, driving the renewals plan.'],
      ['Field capture at plant and in the network', 'Inspections by camera and voice, offline when there is no coverage.'],
      ['Regulatory reporting', 'Condition and performance data ready for your regulator and pricing submissions.'],
      ['One view of linear and point assets', 'Mains and sites in one register, on the map.'],
      ['Works with your systems', 'Connections into GIS, SCADA history and maintenance management.'],
    ],
    questions: [
      ['Criticality\nCan it rank assets by risk?', 'Yes. Criticality and condition combine into a risk score that orders the renewals plan.'],
      ['Linear assets\nCan it handle mains and pipelines?', 'Yes. Linear assets keep their segments and locations, with condition by segment.'],
      ['Pricing submissions\nWill it support our regulatory reporting?', 'Yes. Plans and condition history export in the shape your submission needs.'],
      ['Offline\nDoes capture work without coverage?', 'Yes. Field capture works offline and syncs when back in range.'],
    ],
    stackAi: 'which pump stations are highest risk this year?',
  }),
  P('energy', 'Energy', /energy|power|electric|solar|wind|grid|gas/i, {
    application: 'generation and network asset management', one: 'asset', many: 'assets', portfolio: 'your generation sites, substations and network',
    unit: 'asset', systems: 'your GIS and maintenance system', planWords: 'a condition-based maintenance and replacement plan',
    headline: 'One live record for every energy asset',
    needs: [
      ['Condition-based maintenance', 'Maintenance driven by measured condition, not just the calendar.'],
      ['Safety and compliance', 'Inspection evidence with photos for every asset and every visit.'],
      ['Field capture on site', 'Camera and voice capture, offline at remote sites.'],
      ['Replacement planning', 'Remaining life and risk forecast into a replacement plan.'],
      ['Works with your systems', 'Connections into GIS and maintenance management.'],
    ],
    questions: [
      ['Remote sites\nDoes it work without coverage?', 'Yes. Capture works offline and syncs later.'],
      ['Compliance\nCan we evidence inspections?', 'Yes. Each inspection keeps photos, grades, who and when, ready for audit.'],
      ['Replacement\nCan it forecast replacements?', 'Yes. From condition and remaining life, by year and asset class.'],
    ],
    stackAi: 'which substations are past their inspection date?',
  }),
  P('transport', 'Transport and rail', /transport|rail|road|bridge|port|airport|freight|logistic/i, {
    application: 'corridor and structures asset management', one: 'asset', many: 'assets', portfolio: 'your track, stations, bridges and depots',
    unit: 'asset', systems: 'your maintenance and GIS systems', planWords: 'a corridor renewals plan',
    headline: 'One live record for every asset on the network',
    needs: [
      ['One standard across sites', 'The same inspection standard at every site and depot, nationally.'],
      ['Structures and corridor', 'Bridges, culverts, stations and track in one register, on the map.'],
      ['Faster field capture', 'Camera and voice capture, offline along the corridor.'],
      ['Safety-critical evidence', 'Photos and grades for every inspection, ready for audit.'],
      ['Works with your systems', 'Connections into maintenance management and GIS.'],
    ],
    questions: [
      ['Many sites\nCan we run inspections across the country?', 'Yes. Sites, standards and teams are managed in one place, with results compared nationally.'],
      ['Structures\nCan it handle bridges and culverts?', 'Yes. Each structure keeps its components, condition and inspection history.'],
      ['Offline\nDoes it work along the corridor?', 'Yes. Capture works offline and syncs later.'],
    ],
    stackAi: 'which bridges had condition drop since the last cycle?',
  }),
  P('health', 'Healthcare and aged care', /health|hospital|aged care|medical|clinic|care/i, {
    application: 'facility and medical equipment asset management', one: 'site', many: 'sites', portfolio: 'your hospitals, clinics and aged care homes',
    unit: 'site', systems: 'your facilities and maintenance systems', planWords: 'a facility maintenance and capital plan',
    headline: 'One live record for every facility',
    needs: [
      ['Compliance you can show', 'Inspection and maintenance evidence for accreditation, by site.'],
      ['Facilities that stay available', 'Condition-based maintenance so critical plant doesn’t fail.'],
      ['Faster capture', 'Camera and voice capture across wards, plant rooms and grounds.'],
      ['A capital plan by site', 'Renewals forecast for each facility and the whole estate.'],
      ['Works with your systems', 'Connections into your facilities and maintenance systems.'],
    ],
    questions: [
      ['Accreditation\nCan it support accreditation?', 'Yes. Inspection and maintenance records keep photos and dates for each site.'],
      ['Critical plant\nCan we prioritise critical assets?', 'Yes. Criticality and condition order the maintenance and renewals plans.'],
      ['Many sites\nCan we compare sites?', 'Yes. One standard across the estate, compared site by site.'],
    ],
    stackAi: 'which sites have plant past its service date?',
  }),
  P('education', 'Education', /school|education|universit|college|campus|tafe/i, {
    application: 'campus and building asset management', one: 'building', many: 'buildings', portfolio: 'your campuses, schools and buildings',
    unit: 'building', systems: 'your facilities and finance systems', planWords: 'a building maintenance and capital plan',
    headline: 'One live record for every building',
    needs: [
      ['Condition across every campus', 'One standard for every building, so funding goes where it’s needed.'],
      ['A capital plan you can fund', 'Renewals forecast by building and year, ready for funding bids.'],
      ['Faster capture', 'Camera and voice capture during the school year, without disruption.'],
      ['Compliance', 'Safety and statutory inspections kept with photos and dates.'],
      ['Works with your systems', 'Connections into facilities and finance systems.'],
    ],
    questions: [
      ['Funding bids\nCan it support our capital funding bids?', 'Yes. Condition and forecast renewals export by building, campus and year.'],
      ['Many campuses\nCan we compare campuses?', 'Yes. One standard across every site, compared side by side.'],
      ['Compliance\nCan it track statutory inspections?', 'Yes. Each inspection keeps photos, dates and who did it.'],
    ],
    stackAi: 'which schools need roof works before the next funding round?',
  }),
  P('mining', 'Mining and resources', /mining|mine|resource|minerals|oil|plant|processing/i, {
    application: 'site and fixed plant asset management', one: 'asset', many: 'assets', portfolio: 'your sites, fixed plant and infrastructure',
    unit: 'asset', systems: 'your maintenance system (such as SAP or Pronto) and GIS', planWords: 'a sustaining capital plan',
    headline: 'One live record for every site asset',
    needs: [
      ['Fixed plant condition', 'Structures, conveyors and infrastructure inspected to one standard.'],
      ['Sustaining capital', 'A sustaining capital plan from condition and remaining life.'],
      ['Remote sites', 'Camera and voice capture that works offline on site.'],
      ['Safety evidence', 'Photos and grades for every inspection, for audits and handovers.'],
      ['Works with your systems', 'Connections into your maintenance system and GIS.'],
    ],
    questions: [
      ['Remote\nDoes it work offline on site?', 'Yes. Capture works offline and syncs when connected.'],
      ['Maintenance system\nWill it connect to our maintenance system?', 'Yes. Inspection results and work flow into it through an API.'],
      ['Sustaining capital\nCan it forecast sustaining capital?', 'Yes. Renewals by year from condition and remaining life.'],
    ],
    stackAi: 'which structures on site are rated poor or worse?',
  }),
  P('property', 'Property and construction', /property|construction|developer|real estate|facilit|commercial|retail|build/i, {
    application: 'building handover and facilities asset management', one: 'building', many: 'buildings', portfolio: 'your buildings and projects',
    unit: 'building', systems: 'your property and maintenance systems', planWords: 'a lifecycle and maintenance plan',
    headline: 'One live record for every building',
    needs: [
      ['Handover done right', 'Asset registers, warranties and defects captured from day one of each project.'],
      ['Lifecycle plans', 'A maintenance and lifecycle plan for every building.'],
      ['Faster capture', 'Camera and voice capture during handover and inspections.'],
      ['Defects and warranties', 'Defects tracked to close-out, warranties kept with each asset.'],
      ['Works with your systems', 'Connections into property and maintenance systems.'],
    ],
    questions: [
      ['Handover\nCan it capture the asset register at handover?', 'Yes. Assets, warranties and documents are captured per building and handed over as a live register.'],
      ['Defects\nCan we track defects?', 'Yes. Defects are logged with photos and followed to close-out.'],
      ['Lifecycle\nCan it plan maintenance?', 'Yes. A lifecycle plan for every building from its assets and their condition.'],
    ],
    stackAi: 'which buildings have warranties ending this year?',
  }),
  P('defence', 'Defence and government estate', /defence|defense|military|government|federal|state gov|department/i, {
    application: 'estate and facilities asset management', one: 'facility', many: 'facilities', portfolio: 'your bases, buildings and infrastructure',
    unit: 'facility', systems: 'your estate and maintenance systems', planWords: 'an estate maintenance and capital plan',
    headline: 'One live record for every facility',
    needs: [
      ['One standard across the estate', 'Consistent condition data for every base, building and asset.'],
      ['Assurance', 'Evidence of every inspection for audit and assurance.'],
      ['Faster capture', 'Camera and voice capture, offline where required.'],
      ['A capital plan for the estate', 'Renewals forecast by site and year.'],
      ['Security and hosting', 'Data hosted in Australia, with access controlled by role.'],
    ],
    questions: [
      ['Hosting\nWhere is data held?', 'On AWS in Australia, with access controlled by role.'],
      ['Assurance\nCan it evidence inspections?', 'Yes. Photos, grades, who and when for every inspection.'],
      ['Estate planning\nCan it produce an estate capital plan?', 'Yes. Renewals by site and year from condition and remaining life.'],
    ],
    stackAi: 'which facilities are below the required condition rating?',
  }),
  P('general', 'General', /.*/, {
    application: 'asset management', one: 'asset', many: 'assets', portfolio: 'your assets', unit: 'asset',
    systems: 'the systems you already run', planWords: 'maintenance and long-term capital plans',
    headline: 'One live record for every asset',
    needs: [
      ['Consistent inspections', 'One standard for every assessor and every cycle.'],
      ['Faster capture in the field', 'Camera and voice instead of typing.'],
      ['A clear migration path', 'Existing notes, files and photos moved across.'],
      ['Plans from the data', 'Maintenance and capital plans produced by the platform.'],
      ['Works with what you run', 'Connections into the systems you already use.'],
    ],
    questions: [
      ['Consistency\nHow do we make results consistent?', 'Every assessor grades against the same Standards Library, and Condition Drift flags outliers.'],
      ['Migration\nWhat does moving our data cost?', 'Included in onboarding at no extra cost.'],
      ['Integrations\nWill it connect to our systems?', 'Yes, through APIs, so AssetStack feeds your systems rather than replacing them.'],
    ],
    stackAi: 'which assets need renewal in the next five years?',
  }),
];

export const industryByKey = (key) => INDUSTRIES.find((i) => i.key === key) || INDUSTRIES.at(-1);

/** The profile for an Industry (free text: 'Healthcare', 'Local government' …); General when nothing fits. */
export const industryOf = (sector) => {
  const s = String(sector || '').trim();
  return (s && INDUSTRIES.find((i) => i.key !== 'general' && i.match.test(s))) || industryByKey('general');
};

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * AssetStack's standard proposal for an industry: its cover and sections, with [client], [number] and [price] left for
 * the proposal (a template fills [client] with the company's name).
 */
export function standardDoc(industry = industryByKey('general')) {
  const x = typeof industry === 'string' ? industryByKey(industry) : industry;
  const { one, many, unit } = x;
  return {
    cover: {
      headline: x.headline,
      subtitle: `Consistent condition inspections, a live asset register and ${x.planWords} for ${x.portfolio}, working alongside ${x.systems}.`,
      stats: [
        { value: '[number]', label: `${many} on one platform` },
        { value: '[price]', label: `per ${unit} per year, all inclusive` },
        { value: 'Unlimited', label: 'users' },
        { value: 'AU', label: 'AWS hosting, data stays in Australia' },
      ],
      partner: 'Lycopodium',
    },
    sections: [
      {
        eyebrow: 'Executive summary', heading: `Every ${one} on one platform, feeding the systems you run`,
        lead: `AssetStack gives [client] a live, photo-backed record of every ${one}, and one view across ${x.portfolio}.`,
        body: `AssetStack makes every inspection the same: assessors capture by camera and voice instead of typing, grade against one shared standard, and the platform flags where grades have drifted between assessors or over time. Existing notes, files and photos are migrated during onboarding, so nothing is lost.\n\nFrom there the platform does the planning work: ${x.planWords}, reports, and plain-English answers from StackAI to questions such as “${x.stackAi}”. Clean data flows back into ${x.systems}.`,
        stats: [
          { value: '[number]', label: `${many} in scope` },
          { value: 'Included', label: 'onboarding, data migration and training' },
          { value: 'Unlimited', label: 'users, from asset managers to contractors' },
          { value: '[price]', label: `per ${unit} per year, all inclusive` },
        ],
        cardsTitle: 'The offer at a glance', layout: 'boxes',
        cards: [{ label: `${cap(unit)} licence`, title: `[price] per ${unit} per year` }, { label: 'Onboarding, support and hosting', title: 'Included, no extra fee' }],
        footnote: 'All prices in AUD, excluding GST.',
      },
      {
        eyebrow: 'Understanding your needs', heading: `Consistent data for every ${one}`, lead: 'This is what you have told us the platform needs to do.', layout: 'list',
        cards: x.needs.map(([title, text]) => ({ title, text })),
        note: `AssetStack becomes the inspection, AI and planning layer that feeds ${x.systems}, rather than another system to replace them.`,
      },
      {
        eyebrow: 'Your questions answered', heading: 'What you asked, and our answers',
        table: {
          head: ['Your question', 'Our answer'],
          rows: [
            ['Pricing\nHow is it priced?', `One price per ${unit} per year covers the whole platform. No per-user or per-module fees.`],
            ...x.questions,
            ['Hosting and support\nWhere is data held, and what support is there?', 'AWS servers in Australia, storage included. A dedicated account manager and 24/7 technical support are part of the subscription.'],
          ],
        },
      },
      {
        eyebrow: `What every ${one} gets`, heading: `Every ${one} becomes a live record`, layout: 'grid',
        cards: [
          { title: 'Live asset register', text: `Every ${one} and component, with photos, location, condition and remaining life.` },
          { title: 'Consistent inspections', text: 'One Standards Library for every assessor, with Condition Drift flagging outliers.' },
          { title: 'Camera and voice capture', text: 'Inspection Copilot turns photos and voice notes into graded records.' },
          { title: 'Plans from the data', text: `${cap(x.planWords)}, rolled up across ${x.portfolio}.` },
          { title: 'Reporting and work orders', text: 'Reports, dashboards and work orders from the same record.' },
          { title: 'StackAI and Opportunity Finder', text: 'Plain-English answers from your own data, and grants matched to your works.' },
        ],
      },
      {
        eyebrow: 'Staged rollout', heading: `Proven on your ${many} before you commit`,
        lead: 'Start with a free sandbox, prove the value in a short pilot, then roll out across the portfolio.', layout: 'stages',
        cards: [
          { label: 'Now', title: 'Sandbox', text: `Real ${many} loaded into your own environment\nShared with your team`, tag: 'Free' },
          { label: '[Quarter]', title: 'Pilot', text: `A sample of ${many} inspected on AssetStack\nPlans produced\nIntegrations tested`, tag: '[fee], credited' },
          { label: '[Quarter]', title: 'Rollout', text: 'Onboarding in your priority order\nExisting records migrated\nTeams trained', highlight: true },
          { label: 'Ongoing', title: 'Live and supported', text: 'Dedicated account manager\n24/7 technical support\nNew features as released' },
        ],
        footnote: 'The pilot fee is credited in full against the first year’s subscription when you proceed to the rollout.',
      },
      {
        eyebrow: 'Delivery partner', heading: 'Backed by more than 30 years of engineering', tone: 'blue',
        lead: 'AssetStack is delivered with Lycopodium, an ASX-listed engineering firm founded in Perth in 1992, whose infrastructure team takes assets from design and construction through to asset management and maintenance.',
        stats: [{ value: '1992', label: 'founded in Perth, Western Australia' }, { value: '~1,100', label: 'people across its global business' }, { value: '100+', label: 'clients run on its maintenance management system' }],
      },
      {
        eyebrow: 'Pricing and value', heading: `One price per ${unit}, everything included`,
        lead: 'A single annual subscription covers the full platform, unlimited users, onboarding, training, hosting and support.', pricing: true,
      },
      {
        eyebrow: 'What is included', heading: 'No user, storage or support fees',
        table: { head: [`Included for every ${unit}`, 'Year 1', 'Year 2 onward'], rows: [
          ['Onboarding and training', '✓', '–'], ['Data migration of existing records', '✓', '–'], ['Dedicated account manager', '✓', '✓'],
          ['24/7 technical support', '✓', '✓'], ['Unlimited users', '✓', '✓'], ['Full platform suite and StackAI', '✓', '✓'],
          ['Data hosting and storage on AWS in Australia', '✓', '✓'], ['All software updates and new features', '✓', '✓'],
        ] },
        cardsTitle: 'Next steps', layout: 'list',
        cards: [{ title: '1. Explore the sandbox' }, { title: '2. Agree the pilot scope and success measures' }, { title: '3. Run the pilot' }, { title: '4. Approve the subscription' }],
      },
    ],
  };
}
