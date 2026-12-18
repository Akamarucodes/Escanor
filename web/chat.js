/* Chat core for the web version (P84): stub for the red commit. Every function throws until the green commit writes it. */

function todo(name) { return function () { throw new Error("not implemented: " + name); }; }

export const isRetryable = todo("isRetryable");
export const shouldTryNextModel = todo("shouldTryNextModel");
export const describeFailure = todo("describeFailure");
export const isHardTask = todo("isHardTask");
export const hasImage = todo("hasImage");
export const modelsFor = todo("modelsFor");
export const trimHistory = todo("trimHistory");
export const promptForPersona = todo("promptForPersona");
export const buildRequest = todo("buildRequest");
