const media = '/media/animated-hero/';
export const compactHeroQuery = '(max-width: 800px)';

function product(file, width, height, mobileWidth) {
  return {
    src: media + file + '.webp',
    mobileSrc: media + file + '-mobile.webp',
    srcSet: media + file + '-mobile.webp ' + mobileWidth + 'w, ' + media + file + '.webp ' + width + 'w',
    sizes: '(max-width: 1350px) 41vw, 540px',
    width, height,
  };
}

// Slots describe where a cutout sits. Kind controls its motion, independent of depth.
function layer(file, slot, kind = 'flower') {
  return { src: media + file + '.webp', slot, kind };
}

export const animatedHeroScenes = [
  {
    id: 'wrapped',
    title: ['Wrapped', 'with Love'],
    name: 'Red Velvet Heart Rose & Perfume Gift Box',
    href: '/products/red-velvet-heart-rose-perfume-gift-box',
    theme: { paper: '#f8d8d8', light: '#fff0e8', edge: '#eca5ad', ink: '#651328', accent: '#841c37', shade: '#651028' },
    product: product('heart-box', 1080, 1012, 650),
    layers: [
      layer('burgundy-rose', 'near'),
      layer('blush-rose', 'crown'),
      layer('gold-ribbon', 'horizon', 'ribbon'),
      layer('burgundy-ribbon', 'edge', 'ribbon'),
      layer('crimson-petal', 'high', 'petal'),
      layer('blush-petal', 'low', 'petal'),
    ],
  },
  {
    id: 'bloom',
    title: ['Let Love', 'Bloom'],
    name: 'Pink Floral Initial Hatbox',
    href: '/products/pink-floral-initial-hatbox',
    theme: { paper: '#fff2e5', light: '#fff9ee', edge: '#ebc1c8', ink: '#70374a', accent: '#854659', shade: '#79364a' },
    product: product('initial-hatbox', 1040, 1096, 640),
    layers: [
      layer('pink-lily', 'crown'),
      layer('ivory-gerbera', 'near'),
      layer('blush-rose', 'far'),
      layer('cream-ribbon', 'edge', 'ribbon'),
      layer('blush-petal', 'high', 'petal'),
      layer('ivory-petal', 'low', 'petal'),
    ],
  },
  {
    id: 'extra',
    title: ['A Little', 'Extra Love'],
    name: 'Teal Teddy Floral Drawer Gift Box',
    href: '/products/teal-teddy-floral-drawer-gift-box',
    theme: { paper: '#dcece5', light: '#f6f7e8', edge: '#a3c6ba', ink: '#164d44', accent: '#225a50', shade: '#264c43' },
    product: product('teal-teddy-box', 1080, 1078, 650),
    layers: [
      layer('white-lily', 'crown'),
      layer('pink-lily', 'near'),
      layer('emerald-leaf', 'far', 'petal'),
      layer('emerald-leaf', 'high', 'petal'),
      layer('ivory-petal', 'low', 'petal'),
      layer('cream-ribbon', 'edge', 'ribbon'),
      layer('golden-teddy', 'companion', 'toy'),
    ],
  },
];
