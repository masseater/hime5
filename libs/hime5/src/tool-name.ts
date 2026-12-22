/** @hime5 hime5.tool-name.tool-name */
const TOOL_NAME = "hime5";

/** @hime5 hime5.tool-name.concept-tag */
const CONCEPT_TAG = TOOL_NAME;

/** @hime5 hime5.tool-name.concept-distinct-tag */
const CONCEPT_DISTINCT_TAG = `${TOOL_NAME}-distinct`;

export const toolName = (): typeof TOOL_NAME => TOOL_NAME;

export const conceptTag = (): typeof CONCEPT_TAG => CONCEPT_TAG;

export const conceptDistinctTag = (): typeof CONCEPT_DISTINCT_TAG => CONCEPT_DISTINCT_TAG;
