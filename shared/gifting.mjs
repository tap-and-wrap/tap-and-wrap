export const collections = { signature: 'Signature Boxes', other: 'Other Gifts' };

export const initialOccasions = [
  ['birthday', 'Birthday'], ['love-anniversary', 'Love & Anniversary'],
  ['new-baby', 'New Baby'], ['graduation', 'Graduation'],
  ['thank-you', 'Thank You'], ['corporate', 'Corporate'],
].map(([slug, name], order) => ({ slug, name, order, active: true }));

export const budgets = [
  { label: 'Under EGP 1,000', minPrice: '', maxPrice: '99999' },
  { label: 'EGP 1,000–2,000', minPrice: '100000', maxPrice: '199999' },
  { label: 'EGP 2,000+', minPrice: '200000', maxPrice: '' },
];

export const storefrontDefaults = {
  headline: "Gifts they'll remember, wrapped by hand.",
  introduction: 'Discover our signature gifts or create something uniquely theirs.',
  announcement: 'Pay with InstaPay or cash on delivery',
  reviewStatistic: '4.9 rating · 10,000+ happy customers',
  information: 'Find delivery details and answers to your questions before ordering.',
};
