import { evaluateCheck } from "../src/services/statusEvaluator.js";

const m = (currentStatus, consecutiveFails = 0) => ({ currentStatus, consecutiveFails });

describe("evaluateCheck", () => {
  test("first success moves UNKNOWN to UP without a transition", () => {
    expect(evaluateCheck(m("UNKNOWN"), true, 3)).toEqual({
      status: "UP", consecutiveFails: 0, transition: null,
    });
  });

  test("a single failure on an UP monitor is only a blip", () => {
    expect(evaluateCheck(m("UP"), false, 3)).toEqual({
      status: "UP", consecutiveFails: 1, transition: null,
    });
  });

  test("failures below the threshold keep UNKNOWN as UNKNOWN", () => {
    expect(evaluateCheck(m("UNKNOWN", 1), false, 3)).toEqual({
      status: "UNKNOWN", consecutiveFails: 2, transition: null,
    });
  });

  test("the Nth consecutive failure goes DOWN", () => {
    expect(evaluateCheck(m("UP", 2), false, 3)).toEqual({
      status: "DOWN", consecutiveFails: 3, transition: "WENT_DOWN",
    });
  });

  test("UNKNOWN can also go DOWN", () => {
    expect(evaluateCheck(m("UNKNOWN", 2), false, 3).transition).toBe("WENT_DOWN");
  });

  test("more failures while DOWN do not report a new transition", () => {
    expect(evaluateCheck(m("DOWN", 3), false, 3)).toEqual({
      status: "DOWN", consecutiveFails: 4, transition: null,
    });
  });

  test("a success after DOWN recovers and resets the counter", () => {
    expect(evaluateCheck(m("DOWN", 5), true, 3)).toEqual({
      status: "UP", consecutiveFails: 0, transition: "RECOVERED",
    });
  });

  test("a success in the middle of a streak resets it", () => {
    const afterBlip = evaluateCheck(m("UP", 2), true, 3);
    expect(afterBlip.consecutiveFails).toBe(0);
    expect(evaluateCheck(m("UP", afterBlip.consecutiveFails), false, 3).transition).toBeNull();
  });

  test("threshold 1 goes DOWN immediately", () => {
    expect(evaluateCheck(m("UP"), false, 1).transition).toBe("WENT_DOWN");
  });
});