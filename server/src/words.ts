// Garden words for garden keys and friend codes: 1,024 words, 3 to 7 letters a-z, unique
// first four letters, no homophones, plurals, spelling variants or unkind words (docs/systems/accounts.md).
export const WORDS: readonly string[] = `
  abbey able acorn acre adobe agate agave airy alcove alder alley almond aloe alpine
  alto amber amble amulet anchor anise ant apex apple apricot apron aqua arch aria
  aroma arrow ascot ash aspen aster atlas attic aurora autumn avenue avocado awake awning
  axle azalea azure badger bagel bakery balcony ballad balm bamboo banana banjo banner barley
  barn barrel basalt basil basket batch baton bay bayou bazaar beacon beagle beam bedrock
  beetle begonia bell bench beret beryl birch bird biscuit bison bistro blanket blaze blimp
  bliss bloom blossom bluff blush bobbin bobcat bongo bonnet bonsai boot borage bounce boxwood
  bracken bramble branch bravery breeze brew brick bridge bright brindle bristle brook brush bubble
  bucket bud buggy bulb bumble bundle bunny bunting burlap burrow burst bushel butter buzzard
  cabbage cabin cactus caddy cairn cake calm camel camp canal candle canoe canvas canyon
  cape caramel cargo carol carp cart carve cascade cashew castle catkin catnip cattail cavern
  celery cello chalk chapel chard cheer chef cherub chess chick chime chirp chive chop
  chorus chowder cicada cider circle citadel citrus clam clasp clay clever cliff clipper cloak
  clock cloud clover coach coast cobalt cobble cobweb cocoa comet comfy comma compass conch
  condor conifer cookie copper corgi cork corn cosmos cotton country courage cove cowbell cowslip
  coyote cradle crane crater crayon crest cricket crisp crocus croquet crow crumb crystal cuckoo
  cumin cup cupcake curl cushion custard cypress dahlia dairy daisy dale damson dapple daring
  dart dawn dazzle dell delta denim derby desert dewy diary dig dill dimple diner
  dingo dipper ditty doily dolphin domino doodle doorway dove dozen dream drift drizzle drum
  duck dune dusk dust duvet dwell eager eagle earth easel easy echo eclair eddy
  edge egret eider elder elfin elixir elk elm embark ember emblem emerald enamel encore
  envoy epic equal ermine errand etch evening exhale fable falcon fallow famous fanfare farm
  fathom feast feather felt fen fennel fern ferret fescue festive ficus fiddle field fiesta
  fig finale finch firefly fishing fjord flag flannel flask flax fleece flicker flint flora
  fluff flurry flute fog foggy fold folly fondue ford forest fossil fox freesia fresco
  frill frock frog frolic frond frost fruit fuchsia fudge fungi funnel gable galaxy gallop
  gander gannet garden garlic garnet gather gauze gazelle gecko gem gentle gerbera geyser gherkin
  gibbon giggle gilded ginger glacier glade glen glider glimmer glossy glove glow gnome goblet
  goggles golden gondola goose gopher gorge gorse gosling gourd gown grackle grain granite grape
  gravel greet griddle grotto grouse grove grow guava guide guitar gull gumdrop guppy gust
  haiku halo hamlet hammock hamper hamster handle harmony harp harvest hatch haven hawk hazel
  hazy hearth heath hedge helix hello herald heron hickory hiking hill hinge hobby holiday
  hollow homely honey hoop hop hope hosta hound hubbub huddle hum humble hummock hush
  husky ibis icicle idea igloo iguana image impala inch indigo indoor ink inkwell inland
  inlet insect intro invent iris island ivory ivy jacket jade jaguar jasmine jasper jaunt
  jazz jelly jester jetty jewel jiffy jigsaw jingle jockey jolly jonquil journey jovial joy
  jubilee juggle juice jukebox jumble jumper jungle juniper kale kayak kazoo keel kelp kennel
  kestrel kettle kiln kindle kipper kitchen kite kitten kiwi knoll koala koi kudos kumquat
  label lace ladder ladle lagoon lake lamp landing lantern lapel lapwing larch larder lark
  lasso latch lattice laugh laurel lava lawn layer lazy leaf ledge leeway legend legume
  leisure lemon lemur lens lentil leopard lettuce lever library lichen lilac lily lime limpet
  linden linen linnet lion lively lizard llama loam lobby lobelia locket lodge lofty longbow
  lookout loom lotion lotus lounge lucky lullaby lunar lupin lychee lyric macaw maestro magnet
  magpie mailbox mallow mammoth mango mantle maple marble marina market marmot marsh mascot mason
  matinee mayfly meadow medley meerkat mellow melody mend merry mesa meteor midday milk mill
  mime mimosa minnow mint minute mirror misty mitten model mohair mole monarch monsoon moon
  morsel mosaic moss moth motto mound mousse mudlark muesli muffin mulch mural museum musing
  muskrat mustard myrtle napkin narwhal native nature navy nebula nectar needle neon nest nettle
  newt nimble noble nomad noodle nook north nosegay notch nova novel nugget nursery nutmeg
  oak oasis oat oatmeal oboe ocean ocelot octave octopus odyssey okapi olive onion onward
  onyx opal opera opossum oracle orange orbit orca orchard oregano organ origami oriole osprey
  ostrich otter outback outing outpost oval overall owl owlet oxbow oyster ozone paddle pageant
  pagoda paisley palace palette palm pancake panda pantry papaya paper parade parcel parka parrot
  parsley pastel patch path patio peach peanut pearl pebble pecan pelican pendant penguin pennant
  peony pepper perch peridot petal petunia pewter phlox pick pigment pilgrim pillow pine pinto
  piper planet plaza plover plum pocket pod polar polish polka pollen pomelo pond pony
  poplar poppy porch posy potato pottery pouch prairie prism prune puddle puffin pumice pumpkin
  puppet quail quarry quiet quill quince quiver quokka rabbit raccoon radish raft rainbow raisin
  rake ramble ranger raven reap recipe redwing relic rest rhubarb rhyme ribbon riddle ridge
  ripple river robin rock rook rooster rosy rowan ruby rudder rumble runner rush rustic
  sable saddle safari saffron sage salad salmon salt salvia sand sapling satin satsuma scallop
  scarf scone sedge seek shade shale shell sherbet shimmer shoal shore shovel shower shrub
  sift silk silver simple sing sketch skip sky skylark slate sleepy slipper slope smile
  snail snipe snow snug sock sofa soft sonnet sorrel spaniel sparrow spice spinach spiral
  splash sponge spoon spring sprout spruce spur squash stable stamp star stem still stir
  stitch stoat stone straw stream sturdy sugar summer sunbeam sundial sunny supper swallow swan
  sweater swift swim tabby tadpole tangle tapir tarn tassel teal teapot tempo tend tent
  thaw thicket thimble thistle thorn thread thrush ticket tidy timber tinker toast toffee token
  tomato tonic topaz torch toucan tower trail travel tree trellis trinket trophy trout trowel
  tuft tulip tumble tundra tunnel turnip turtle tweed twig twine untold upland valley vanilla
  velvet verbena vessel vine violet vole voyage waffle wagon wagtail walnut walrus wander warbler
  warm warthog water waxwing weasel weaver wedge wheat whisker whittle wicker willow wind winter
  wise wolf wombat wonder woolly wren yak yarrow yodel yonder yucca zebra zephyr zest
  zinnia zircon
`
  .trim()
  .split(/\s+/);

const WORD_SET: ReadonlySet<string> = new Set(WORDS);

export const FRIEND_CODE_WORDS = 3;
/** A friend code as stored and shown: three garden words and two digits (`plum-wren-moss-73`). */
export const FRIEND_CODE = /^[a-z]{3,7}-[a-z]{3,7}-[a-z]{3,7}-[0-9]{2}$/;

/** A typed friend code read loosely (case, width, spaces or dashes), or null when it cannot be one. */
export function canonicalFriendCode(raw: string): string | null {
  if (raw.length > 100) return null;
  const parts = raw.normalize('NFKC').toLowerCase().match(/[a-z]+|[0-9]+/g) ?? [];
  if (parts.length !== FRIEND_CODE_WORDS + 1) return null;
  const words = parts.slice(0, FRIEND_CODE_WORDS);
  const digits = parts[FRIEND_CODE_WORDS] as string;
  if (!words.every((w) => WORD_SET.has(w)) || !/^[0-9]{2}$/.test(digits)) return null;
  return [...words, digits].join('-');
}
