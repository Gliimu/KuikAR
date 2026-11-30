// server.js
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true })); // For Paystack webhook

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

async function getCaller(req) {
  const token = getBearerToken(req);
  if (!token) return null;

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', user.id)
    .single();

  if (!profile || !profile.organization_id) return null;
  return { user, profile };
}

function isManager(profile) {
  return profile?.role === 'manager' || profile?.role === 'admin';
}

const DEFAULT_PASSWORD = 'Kuikar4u&me';

// Pricing Constants
const PRICING = {
  monthly: { amount: 35600, duration_days: 30, label: 'Monthly' },
  biannual: { amount: 203700, duration_days: 182, label: 'Biannual (6 months)' },
  annual: { amount: 407300, duration_days: 365, label: 'Annual (1 year)' }
};

// Paystack Configuration
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://kuikar.pages.dev';

app.get('/', (req, res) => {
  res.send('KuikAR Backend is running!');
});

// =========================================
// USER MANAGEMENT ROUTES
// =========================================

// Create user with Username
app.post('/api/create-user', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only managers can add users' });
  }

  const { username, full_name, role, category } = req.body;

  if (!username || !full_name || !role || !category) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!['pos_attendant', 'admin', 'manager'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  const organizationId = caller.profile.organization_id;

  try {
    const fakeEmail = `${username.toLowerCase().replace(/\s+/g, '')}@ramsypos.app`;

    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: fakeEmail,
      password: DEFAULT_PASSWORD,
      email_confirm: true,
      user_metadata: {
        full_name: full_name,
        role: role,
        category: category,
        organization_id: organizationId
      }
    });

    if (error) throw error;

    // The auth trigger may create the profile row without an org; make sure
    // the new user belongs to the manager's organization.
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .upsert({
        id: data.user.id,
        full_name: full_name,
        role: role,
        category: category,
        organization_id: organizationId
      }, { onConflict: 'id' });

    if (profileError) throw profileError;

    // Create trial subscription for new users
    const trialStart = new Date();
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + 3); // 3 days trial

    const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
      user_id: data.user.id,
      organization_id: organizationId,
      plan: 'trial',
      status: 'trial',
      trial_start_date: trialStart.toISOString(),
      trial_end_date: trialEnd.toISOString()
    });

    if (subError) throw subError;

    res.status(200).json({ 
      message: `User created! They can log in with username: ${username} and password: ${DEFAULT_PASSWORD}` 
    });
  } catch (error) {
    console.error('Error creating user:', error);
    res.status(500).json({ error: error.message });
  }
});

// Manager Reset Password
app.post('/api/reset-password', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only managers can reset passwords' });
  }

  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'Missing user_id' });

  try {
    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('id, organization_id')
      .eq('id', user_id)
      .single();

    if (!target || target.organization_id !== caller.profile.organization_id) {
      return res.status(404).json({ error: 'User not found in your organization' });
    }

    const { error } = await supabaseAdmin.auth.admin.updateUserById(
      user_id,
      { password: DEFAULT_PASSWORD }
    );

    if (error) throw error;

    res.status(200).json({ message: `Password reset to default (${DEFAULT_PASSWORD})` });
  } catch (error) {
    console.error('Error resetting password:', error);
    res.status(500).json({ error: error.message });
  }
});

// =========================================
// SUBSCRIPTION ROUTES
// =========================================

// Get subscription status
app.get('/api/subscription/:userId', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { userId } = req.params;
  const organizationId = caller.profile.organization_id;

  if (userId !== caller.user.id) {
    if (!isManager(caller.profile)) {
      return res.status(403).json({ error: 'Not allowed' });
    }
    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', userId)
      .single();
    if (!target || target.organization_id !== organizationId) {
      return res.status(403).json({ error: 'Not allowed' });
    }
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('subscriptions')
      .select('*')
      .eq('user_id', userId)
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();

    if (error && error.code !== 'PGRST116') throw error;

    if (!data) {
      // Auto-create a trial subscription for existing users who don't have one
      const trialStart = new Date();
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + 3);

      const { data: newSub, error: insertError } = await supabaseAdmin
        .from('subscriptions')
        .insert({
          user_id: userId,
          organization_id: organizationId,
          plan: 'trial',
          status: 'trial',
          trial_start_date: trialStart.toISOString(),
          trial_end_date: trialEnd.toISOString()
        })
        .select()
        .single();

      if (insertError) throw insertError;

      return res.status(200).json({
        ...newSub,
        is_active: true,
        expiry_date: trialEnd.toISOString()
      });
    }

    // Check if subscription is still active
    const now = new Date();
    let isActive = false;
    let expiryDate = null;

    if (data.status === 'trial') {
      expiryDate = new Date(data.trial_end_date);
      isActive = expiryDate > now;
    } else if (data.status === 'active') {
      expiryDate = new Date(data.subscription_end_date);
      isActive = expiryDate > now;
    }

    // If expired, update status
    if (!isActive && data.status !== 'expired') {
      await supabaseAdmin
        .from('subscriptions')
        .update({ status: 'expired' })
        .eq('id', data.id);
      data.status = 'expired';
    }

    res.status(200).json({
      ...data,
      is_active: isActive,
      expiry_date: expiryDate
    });
  } catch (error) {
    console.error('Error fetching subscription:', error);
    res.status(500).json({ error: error.message });
  }
});

// Initialize Paystack Payment
app.post('/api/paystack/initialize', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { userId, plan, email } = req.body;

  if (!userId || !plan || !PRICING[plan]) {
    return res.status(400).json({ error: 'Invalid user ID or plan' });
  }
  if (userId !== caller.user.id) {
    return res.status(403).json({ error: 'You can only pay for your own account' });
  }

  const organizationId = caller.profile.organization_id;
  const pricing = PRICING[plan];

  try {
    // Initialize Paystack transaction
    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: email || 'manager@ramsypos.app',
        amount: pricing.amount * 100, // Paystack expects amount in kobo
        callback_url: `${FRONTEND_URL}/#payments`,
        metadata: {
          user_id: userId,
          organization_id: organizationId,
          plan: plan,
          amount: pricing.amount,
          duration_days: pricing.duration_days,
          custom_fields: [
            { display_name: 'User ID', variable_name: 'user_id', value: userId },
            { display_name: 'Plan', variable_name: 'plan', value: plan },
            { display_name: 'Duration', variable_name: 'duration_days', value: pricing.duration_days.toString() }
          ]
        }
      })
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      throw new Error(paystackData.message || 'Failed to initialize payment');
    }

    res.status(200).json({
      authorization_url: paystackData.data.authorization_url,
      reference: paystackData.data.reference
    });
  } catch (error) {
    console.error('Error initializing payment:', error);
    res.status(500).json({ error: error.message });
  }
});

// Verify Paystack Payment
app.get('/api/paystack/verify/:reference', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { reference } = req.params;

  try {
    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${reference}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`
      }
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      throw new Error(paystackData.message || 'Failed to verify payment');
    }

    if (paystackData.data.status !== 'success') {
      return res.status(400).json({ error: 'Payment not successful', status: paystackData.data.status });
    }

    // Extract metadata
    const metadata = paystackData.data.metadata;
    const userId = metadata.user_id;
    const plan = metadata.plan;
    const durationDays = metadata.duration_days;
    const amountPaid = metadata.amount;

    const { data: buyer } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', userId)
      .single();

    if (!buyer?.organization_id) {
      return res.status(400).json({ error: 'No organization found for this user' });
    }
    if (userId !== caller.user.id &&
        !(isManager(caller.profile) && buyer.organization_id === caller.profile.organization_id)) {
      return res.status(403).json({ error: 'Not allowed' });
    }

    // Calculate subscription dates
    const startDate = new Date();
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + parseInt(durationDays));

    // Update subscription in database
    const { data: subData, error: subError } = await supabaseAdmin
      .from('subscriptions')
      .insert({
        user_id: userId,
        organization_id: buyer.organization_id,
        plan: plan,
        status: 'active',
        trial_start_date: new Date().toISOString(),
        trial_end_date: new Date().toISOString(),
        subscription_start_date: startDate.toISOString(),
        subscription_end_date: endDate.toISOString(),
        amount_paid: amountPaid,
        paystack_reference: reference
      });

    if (subError) throw subError;

    res.status(200).json({
      message: 'Payment verified and subscription activated!',
      plan: plan,
      amount: amountPaid,
      expiry_date: endDate.toISOString()
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    res.status(500).json({ error: error.message });
  }
});

// Paystack Webhook (automatic confirmation)
app.post('/api/paystack/webhook', async (req, res) => {
  const event = req.body;

  // Verify the event (in production, you should verify the signature)
  // const hash = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY).update(JSON.stringify(req.body)).digest('hex');
  // if (hash !== req.headers['x-paystack-signature']) return res.status(401).send('Unauthorized');

  if (event.event === 'charge.success') {
    const data = event.data;
    const metadata = data.metadata;
    const userId = metadata.user_id;
    const plan = metadata.plan;
    const durationDays = metadata.duration_days;
    const amountPaid = metadata.amount;

    const startDate = new Date();
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + parseInt(durationDays));

    try {
      const { data: buyer } = await supabaseAdmin
        .from('profiles')
        .select('organization_id')
        .eq('id', userId)
        .single();

      if (!buyer?.organization_id) {
        throw new Error(`No organization found for user ${userId}`);
      }

      await supabaseAdmin.from('subscriptions').insert({
        user_id: userId,
        organization_id: buyer.organization_id,
        plan: plan,
        status: 'active',
        trial_start_date: new Date().toISOString(),
        trial_end_date: new Date().toISOString(),
        subscription_start_date: startDate.toISOString(),
        subscription_end_date: endDate.toISOString(),
        amount_paid: amountPaid,
        paystack_reference: data.reference
      });

      res.status(200).send('Webhook received');
    } catch (error) {
      console.error('Webhook error:', error);
      res.status(500).send('Webhook error');
    }
  } else {
    res.status(200).send('Event ignored');
  }
});

// Delete user with password verification
app.post('/api/delete-user', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only managers can delete users' });
  }

  const { user_id, manager_password } = req.body;

  if (!user_id || !manager_password) {
    return res.status(400).json({ error: 'Missing user_id or manager_password' });
  }
  if (user_id === caller.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }

  try {
    const organizationId = caller.profile.organization_id;

    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('id, organization_id')
      .eq('id', user_id)
      .single();

    if (!target || target.organization_id !== organizationId) {
      return res.status(404).json({ error: 'User not found in your organization' });
    }

    const { error: pwError } = await supabaseAdmin.auth.signInWithPassword({
      email: caller.user.email,
      password: manager_password
    });

    if (pwError) {
      return res.status(401).json({ error: 'Incorrect password' });
    }

    // 1. Delete related records first (to avoid foreign key constraint errors)
    
    // Delete subscriptions
    const { error: subError } = await supabaseAdmin
      .from('subscriptions')
      .delete()
      .eq('user_id', user_id)
      .eq('organization_id', organizationId);
    
    if (subError) console.log('Note: Could not delete subscriptions:', subError.message);
    
    // Delete messages sent by user
    const { error: msgError } = await supabaseAdmin
      .from('messages')
      .delete()
      .eq('sender_id', user_id)
      .eq('organization_id', organizationId);
    
    if (msgError) console.log('Note: Could not delete messages:', msgError.message);
    
    // Delete profile
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .delete()
      .eq('id', user_id)
      .eq('organization_id', organizationId);
    
    if (profileError) console.log('Note: Could not delete profile:', profileError.message);
    
    // 2. Now delete the auth user
    const { data, error } = await supabaseAdmin.auth.admin.deleteUser(user_id);
    
    if (error) throw error;

    res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
