# 238 · GO7: The coast pine's trunk through the paper margin

**What.** The owner saw the leaning pine as "still a placeholder": in the 1470×694 window the
middle of its trunk was washed out by the left paper margin (ADR 0387), while its crown and foot
were solid. The coast's margin field (`coastMarginField`) now lets go over the pine's wood: a
2-unit mask built once from `PINE_FORM`'s trunk, limbs and stubs (`pineHold`). Both the margins
step and the sky and sea plates read this field, so the trunk stays opaque in every light and
takes the plates' tint like the rest of the painting. The hold eases off only within 24 units of
the picture's left edge, so the limb tips and the crown still dissolve into the paper as designed.

**Checked.** Shots at noon before and after, and at sunset after: the trunk and limbs are solid
from roots to crown. Outside the pine (more than 240 px from the left edge), fewer than 200 pixels
differ, which is the sea's shimmer. The new unit test checks that the field is 0 on every
trunk and limb sample. The mask takes about 3 ms to build, once per process. The field costs the
same as before (about 25 ms for a whole-world 4-unit grid in node, with or without the hold).

**Pins.** The coast daylight plate hashes (all four phases) moved. No landscape pins.

**Left.** The night plate was not shot. At sunset the trunk picks up the sea plate's warm band
where it stands in front of it, like the cliffs do.
