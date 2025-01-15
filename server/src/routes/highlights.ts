import {Hono} from "hono";
import { createErrorResponse } from "../errors/error.js";
import {z} from 'zod';
import dotenv from "dotenv";
import {EntityManager} from "@mikro-orm/core";
import { isLoggedIn } from "../middleware/isLoggedIn.js";
import { isAdmin } from "../middleware/isAdmin.js";
import {updateHighlight, deleteHighlight} from "../controllers/highlightController.js";
import {createHighlight, approveHighlightSuggestion} from "../controllers/highlightController.js";
import {getAllHighlights, getHighlightById} from "../controllers/highlightController.js";
import logger from "../utils/logger.js";
import {
    createFeedback, deleteFeedback,
    getFeedbackByHighlight,
    getFeedbackById,
    updateFeedback
} from "../controllers/feedbackController.js";
import type {User} from "../models/user.js";
import {getUserByEmail, getUserById} from "../controllers/userController.js";
import {isUser} from "../middleware/isUser.js";

dotenv.config();

const highlights = new Hono();

const highlightSchema = z.object({
    name: z.string(),
    description: z.string(),
    category: z.string(),
    latitude:z.number().nullable(),
    longitude:z.number().nullable(),
    is_approved: z.boolean().default(false),
    businessDescription: z.string().optional()
})

const feedbackSchema = z.object({
    rating: z.number(),
    feedbackMessage: z.string().optional().default(''),
    is_approved: z.boolean().default(false)
})

const feedbackUpdateSchema = z.object({
    rating: z.number(),
    comment: z.string().nullable(),
    is_approved: z.boolean()
})

const numberIdSchema = z.object({id: z.preprocess((val) => Number(val), z.number())});

/**
 * Handles fetching all highlights.
 *
 * @param ctx - The Hono context object.
 * @returns A response the list of highlights or an error message.
 */
highlights.get('/', async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const highlights = await getAllHighlights(em);

        return ctx.json({highlights}, 200)
    }catch (error){
        logger.error('Error while fetching highlights', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles fetching a highlight by id.
 *
 * @param ctx - The Hono context object.
 * @returns A response with the highlight or an error message.
 */
highlights.get('/:id', async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const { id } = ctx.req.param();
        const highlight = await getHighlightById(em, parseInt(id));

        if (!numberIdSchema.safeParse(id).success){
            return ctx.json({message: 'Invalid ID'}, 400);
        }

        if (highlight === null){
            return ctx.json({message: 'Highlight not found'}, 404);
        }

        return ctx.json({highlight}, 200)
    }catch (error){
        logger.error('Error while fetching highlight', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Fetches all feedback by highlight id.
 *
 * @param ctx - The Hono context object.
 * @returns A response the list of feedbacks or an error message.
 */
highlights.get('/:id/feedbacks', async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const params = numberIdSchema.safeParse(ctx.req.param());
        if (!params.success){
            return ctx.json(createErrorResponse(400, 'Invalid highlightId parameter'), 400)
        }

        const {id} = params.data;

        const feedbacks = await getFeedbackByHighlight(em, id);

        if (!feedbacks){
            return ctx.json({message: 'No feedbacks found'}, 404);
        }

        const formattedFeedbacks = feedbacks
            .filter(feedback => feedback.is_approved)
            .map(feedback => ({
                id: feedback.id,
                highlight: {
                    id: feedback.highlight?.id,
                    name: feedback.highlight?.name
                },
                user: {
                    id: feedback.user.id,
                    username: feedback.user.username
                },
                rating: feedback.rating,
                comment: feedback.comment
            }));

        return ctx.json(formattedFeedbacks, 200);
    }catch (error){
        logger.error('Error while fetching feedbacks', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

highlights.post('/:id/feedbacks', isLoggedIn, isUser,async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const userPayload = ctx.get('jwtPayload') as User;
        const { id } = ctx.req.param();
        const body = await ctx.req.json();

        const feedback = feedbackSchema.safeParse(body);
        if (!feedback.success){
            return ctx.json({ message: 'Invalid feedback data' }, 400);
        }

        const { rating, feedbackMessage } = feedback.data;

        const user = await getUserByEmail(em, userPayload.email);

        if (!user){
            return ctx.json({message: 'User not found'}, 404);
        }
        await createFeedback(em, parseInt(id), user, rating, feedbackMessage);

        return ctx.json({ message: 'Feedback submitted successfully' }, 201);
    } catch (error) {
        logger.error('Error while submitting feedback: ' + error);
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
});

/**
 * Handles creating a highlight.
 *
 * @param ctx - The Hono context object.
 * @param isLoggedIn - Middleware so only logged-in users can use.
 * @returns A response with a success or error message.
 */
highlights.post('/', isLoggedIn, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const body = await ctx.req.json();
        const highlight = highlightSchema.safeParse(body);

        if (!highlight.success){
            return ctx.json(createErrorResponse(400, 'Invalid data'), 400);
        }

        const payload = ctx.get('jwtPayload') as User

        const user = await getUserById(em, payload.id)

        if (user === null){
            return ctx.json(createErrorResponse(404, 'User not found'), 404);
        }

        if (user.isAdmin || user.verified){
            highlight.data.is_approved = true
        } else {
            highlight.data.is_approved = false
        }

        await createHighlight(em, highlight.data);

        return ctx.json({message: 'Highlight created successfully'}, 201)
    }catch (error){
        logger.error('Error while creating highlight', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles approving a highlight suggestion.
 *
 * @param ctx - The Hono context object.
 * @param isAdmin - Middleware so only admins can use.
 * @returns A response with a success or error message.
 */
highlights.put('/:id/approve', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const {id} = ctx.req.param();
        const highlight = await getHighlightById(em, id)
        if (highlight === null){
            return ctx.json({message: 'Highlight not found'}, 404);
        }

        if (!numberIdSchema.safeParse(id).success){
            return ctx.json(createErrorResponse(400, 'Invalid highlightId parameter'), 400)
        }

        await approveHighlightSuggestion(em, parseInt(id));

        return ctx.json({message: `Highlight with ID ${id} approved`}, 200)
    }catch (error){
        logger.error('Error while approving highlight', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles updating a highlight.
 *
 * @param ctx - The Hono context object.
 * @param isAdmin - Middleware so only admins can use.
 * @returns A response with a success or error message.
 */
highlights.put('/:id', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const id = parseInt(ctx.req.param('id'))

        const highlight = await getHighlightById(em, id);

        if (!highlight){
            return ctx.json({message: `Highlight not found`}, 404);
        }

        const body = await ctx.req.json();
        const highlightData = highlightSchema.safeParse(body)
        if (!highlightData.success){
            return ctx.json({message: `Invalid query parameter`}, 400);
        }

        await updateHighlight(em, id, highlightData.data);

        return ctx.json({message: `Highlight with ID ${id} updated`}, 200);
    }catch (error){
        logger.error('Error while updating highlight', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

highlights.put('/:id/feedbacks/:feedbackId', isLoggedIn, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const {id, feedbackId} = ctx.req.param();
        const feedback = await getFeedbackById(em, feedbackId)
        const highlight = await getHighlightById(em, id);
        const body = await ctx.req.json();

        const feedbackParams = parseInt(feedbackId)
        if (!feedbackParams){
            return ctx.json(createErrorResponse(400, 'Invalid feedbackId parameter'), 400)
        }
        const idParams = parseInt(id)
        if (!idParams){
            return ctx.json(createErrorResponse(400, 'Invalid id parameter'), 400)
        }

        if (feedback === null){
            return ctx.json(createErrorResponse(404, 'Feedback not found'), 404)
        }

        if (highlight === null){
            return ctx.json(createErrorResponse(404, 'Highlight not found'), 404)
        }

        const payload = ctx.get('jwtPayload') as User

        const user = await getUserById(em, payload.id)

        if (user === null){
            return ctx.json(createErrorResponse(404, 'User not found'), 404);
        }


        if (payload.id !== feedback.user.id && !payload.isAdmin ){
            return ctx.json(createErrorResponse(403,
                'You are not allowed to update this feedback'), 403)
        }

        await em.populate(feedback, 'user')

        feedback.comment = body.comment || feedback.comment;
        feedback.rating = body.rating || feedback.rating;

        await em.persistAndFlush(feedback);

        return ctx.json({message: 'Feedback updated successfully'}, 200);
    }catch (error){
        logger.error('Error while updating feedback', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles deleting a highlight.
 *
 * @param ctx - The Hono context object.
 * @param isAdmin - Middleware so only admins can use.
 * @returns A response with a success or error message.
 */
highlights.delete('/:id', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const {id} = ctx.req.param();
        const highlight = getHighlightById(em, id)
        if (highlight === null){
            return ctx.json({message: 'Highlight not found'}, 404);
        }

        if (!numberIdSchema.safeParse(id).success){
            return ctx.json({message: 'Invalid ID'}, 400);
        }

        await deleteHighlight(em, parseInt(id));

        return ctx.json({message: `Highlight with ID ${id} deleted`}, 200)
    }catch (error){
        logger.error('Error while deleting highlight', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
});

/**
 * Handles deleting a feedback.
 *
 * @param ctx - The Hono context object.
 * @returns A response with a success or error message.
 */
highlights.delete('/:id/feedbacks/:feedbackId', isLoggedIn, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const {id, feedbackId} = ctx.req.param();
        const feedback = await getFeedbackById(em, feedbackId)
        const highlight = await getHighlightById(em, id);

        const feedbackParams = parseInt(feedbackId)
        if (!feedbackParams){
            return ctx.json(createErrorResponse(400, 'Invalid feedbackId parameter'), 400)
        }
        const idParams = parseInt(id)
        if (!idParams){
            return ctx.json(createErrorResponse(400, 'Invalid id parameter'), 400)
        }

        if (feedback === null){
            return ctx.json(createErrorResponse(404, 'Feedback not found'), 404)
        }

        if (highlight === null){
            return ctx.json(createErrorResponse(404, 'Highlight not found'), 404)
        }

        const payload = ctx.get('jwtPayload') as User

        const user = await getUserById(em, payload.id)

        if (user === null){
            return ctx.json(createErrorResponse(404, 'User not found'), 404);
        }


        if (payload.id !== feedback.user.id && !payload.isAdmin ){
            return ctx.json(createErrorResponse(403,
                'You are not allowed to update this feedback'), 403)
        }

        await deleteFeedback(em, feedbackId);

        return ctx.json({message: 'Feedback deleted successfully'}, 200);
    } catch (error) {
        logger.error('Error while deleting feedback', {error: error});
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
      }
      });

export default highlights;