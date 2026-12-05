import Big from "big.js";

/**
 * Shared big.js configuration. The default 20 decimal places silently rounds
 * the tiny rates of huge-supply tokens (1e-15 and below) and can round them to 0,
 * so all core maths imports Big from here with 40 decimal places.
 */
Big.DP = 40;
Big.RM = Big.roundHalfEven;

export default Big;
