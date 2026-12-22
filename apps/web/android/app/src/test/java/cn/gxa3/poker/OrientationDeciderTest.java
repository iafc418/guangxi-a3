package cn.gxa3.poker;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/** JVM unit tests for the pure gravity -> orientation logic (no Android runtime). */
public class OrientationDeciderTest {

    @Test
    public void uprightPortraitStaysPortrait() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(0f, 9.81f, 0);
        assertEquals(OrientationDecider.PORTRAIT, d.update(0f, 9.81f, 300));
    }

    @Test
    public void counterClockwiseTiltBecomesLandscape() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(9.81f, 0f, 0);
        assertEquals(OrientationDecider.LANDSCAPE, d.update(9.81f, 0f, 300));
    }

    @Test
    public void clockwiseTiltBecomesReverseLandscape() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(-9.81f, 0f, 0);
        assertEquals(OrientationDecider.REVERSE_LANDSCAPE, d.update(-9.81f, 0f, 300));
    }

    @Test
    public void flatOnTableIsPortrait() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(0f, 0f, 0);
        assertEquals(OrientationDecider.PORTRAIT, d.update(0f, 0f, 300));
    }

    @Test
    public void upsideDownIsPortrait() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(0f, -9.81f, 0);
        assertEquals(OrientationDecider.PORTRAIT, d.update(0f, -9.81f, 300));
    }

    @Test
    public void returningUprightRestoresPortrait() {
        OrientationDecider d = new OrientationDecider(200);
        d.update(9.81f, 0f, 0);
        assertEquals(OrientationDecider.LANDSCAPE, d.update(9.81f, 0f, 300));
        d.update(0f, 9.81f, 400);
        assertEquals(OrientationDecider.PORTRAIT, d.update(0f, 9.81f, 700));
    }

    @Test
    public void hysteresisKeepsCurrentNearBoundary() {
        // ~35.5 degrees: below the 55 degree entry threshold, above the 35 degree exit.
        assertEquals(OrientationDecider.PORTRAIT,
            OrientationDecider.classify(5f, 7f, OrientationDecider.PORTRAIT));
        assertEquals(OrientationDecider.LANDSCAPE,
            OrientationDecider.classify(5f, 7f, OrientationDecider.LANDSCAPE));
        // 90 degrees is well inside the landscape band in both directions.
        assertEquals(OrientationDecider.LANDSCAPE,
            OrientationDecider.classify(9.81f, 0f, OrientationDecider.PORTRAIT));
        assertEquals(OrientationDecider.REVERSE_LANDSCAPE,
            OrientationDecider.classify(-9.81f, 0f, OrientationDecider.PORTRAIT));
    }

    @Test
    public void shortTiltDoesNotSwitch() {
        OrientationDecider d = new OrientationDecider(280);
        d.update(9.81f, 0f, 0);
        d.update(9.81f, 0f, 100);
        assertEquals(OrientationDecider.PORTRAIT, d.update(9.81f, 0f, 200));
        // Back upright before the hold time: the pending switch is cancelled.
        d.update(0f, 9.81f, 250);
        d.update(9.81f, 0f, 400);
        d.update(9.81f, 0f, 600);
        assertEquals(OrientationDecider.PORTRAIT, d.getCurrent());
    }

    @Test
    public void resetReturnsToPortrait() {
        OrientationDecider d = new OrientationDecider(0);
        assertEquals(OrientationDecider.LANDSCAPE, d.update(9.81f, 0f, 0));
        d.reset();
        assertEquals(OrientationDecider.PORTRAIT, d.getCurrent());
    }
}
