// Copyright (c) Meta Platforms, Inc. and affiliates.

/**
 * @file evaluate.worker.ts
 * @input One `EvaluationJob` per job
 * @output An `Evaluation`
 * @position TopoIcon playground, evaluation; started by evaluateLibrary.ts
 */

import {answerJobs} from '../upload/workerPool';
import {runJob} from './job';

answerJobs(Promise.resolve(runJob));
