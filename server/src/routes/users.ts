import {Hono} from "hono";
import { createErrorResponse } from "../errors/error.js";
import dotenv from "dotenv";
import {EntityManager} from "@mikro-orm/core";
import {getAllUsers, getUserById, deleteUser} from "../controllers/userController.js";
import { isAdmin } from "../middleware/isAdmin.js";
import logger from "../utils/logger.js";
import {isLoggedIn} from "../middleware/isLoggedIn.js";
import {deleteFeedback,
    getFeedbackByUserId,
    getFeedbackById} from "../controllers/feedbackController.js";
import {validate} from "uuid";

dotenv.config();

const users = new Hono();

/**
 * Handles fetching all users.
 *
 * @param isAdmin - Middleware so only admins can use.
 * @param ctx - The Hono context object.
 * @returns A response the list of users or an error message
 */
users.get('/', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const users = await getAllUsers(em);

        return ctx.json({users}, 200);
    }catch (error){
        logger.error('Error while fetching users', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles fetching a user by id.
 *
 * @param isAdmin - Middleware so only admins can use.
 * @param ctx - The Hono context object.
 * @returns A response with the user or an error message.
 */
users.get('/:id', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const { id } = ctx.req.param();
        const user = await getUserById(em, id);

        if (!user){
            return ctx.json({message: 'User not found'}, 404);
        }
        if (!validate(id)){
            return ctx.json(createErrorResponse(400, 'Invalid userId parameter'), 400)
        }

        return ctx.json({user}, 200);
    }catch (error){
        logger.error('Error while fetching user', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Fetches all feedback by highlight id.
 *
 * @param ctx - The Hono context object.
 * @param isAdmin - Middleware so only admins can use.
 * @returns A response the list of feedbacks or an error message.
 */
users.get('/:id/feedbacks', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const {id} = ctx.req.param();

        const user = await getUserById(em, id);
        if (!validate(id)){
            return ctx.json(createErrorResponse(400, 'Invalid userId parameter'), 400)
        }

        if (!user){
            return ctx.json(createErrorResponse(404, 'User not found'), 404)
        }



        const feedback = await getFeedbackByUserId(em, id);

        if(feedback?.length === 0){
            return ctx.json({message: 'No feedback found'}, 404);
        }

        return ctx.json(feedback, 200);
    }catch (error){
        logger.error('Error while fetching feedbacks', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles deleting a user.
 *
 * @param ctx - The Hono context object.
 * @returns A response with a success or error message.
 */
users.delete('/:id', isLoggedIn, isAdmin, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;
        const { id } = ctx.req.param();

        const user = await getUserById(em, id);

        if (!user){
            return ctx.json({message: 'User not found'}, 404)
        }

        if (!validate(id)){
            return ctx.json(createErrorResponse(400, 'Invalid userId parameter'), 400)
        }

        await deleteUser(em, id);

        return ctx.json({message: 'User deleted successfully'}, 200)
    }catch (error){
        logger.error('Error while deleting user', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

/**
 * Handles deleting a feedback.
 *
 * @param ctx - The Hono context object.
 * @param isAdmin - Middleware so only admins can use.
 * @returns A response with a success or error message.
 */
users.delete('/:id/feedbacks/:feedbackId', isLoggedIn, async (ctx) => {
    try {
        const em = ctx.get('em' as 'jwtPayload') as EntityManager;

        const {id, feedbackId} = ctx.req.param();

        const feedback = await getFeedbackById(em, feedbackId)

        const feedbackParams = parseInt(feedbackId)

        if (!feedbackParams){
            return ctx.json(createErrorResponse(400, 'Invalid feedbackId parameter'), 400)
        }

        if (!validate(id)){
            return ctx.json(createErrorResponse(400, 'Invalid userId parameter'), 400)
        }

        const user = await getUserById(em, id);
        if (!user){
            return ctx.json(createErrorResponse(404, 'User not found'), 404)
        }

        if (feedback === null){
            return ctx.json(createErrorResponse(404, 'Feedback not found'), 404)
        }

        if (user.isAdmin || feedback.user.id === id){
            await deleteFeedback(em, feedbackParams);
            return ctx.json({message: 'Feedback deleted successfully'}, 200);
        }
    }catch (error){
        logger.error('Error while deleting feedback', { error: error });
        return ctx.json(createErrorResponse(500, 'Internal error'), 500);
    }
})

export default users;